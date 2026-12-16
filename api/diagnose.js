const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const { ResponsesWS } = require('openai/resources/responses/ws');
const { createClient } = require('@supabase/supabase-js');

const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const MAX_LOG_LENGTH = 50000;
const MAX_TOOL_CALLS = 6;
const MAX_SEARCH_FILES = 1200;
const MAX_SEARCH_OUTPUT = 10000;
const SOURCE_EXTENSIONS = new Set(['.c', '.cc', '.cpp', '.cs', '.go', '.h', '.hpp', '.java', '.js', '.jsx', '.md', '.py', '.rb', '.rs', '.sh', '.sql', '.swift', '.ts', '.tsx', '.vue', '.yaml', '.yml', '.json', '.toml', '.ini', '.cfg', '.xml', '.txt']);
const IGNORED_DIRECTORIES = new Set(['.git', 'build', 'coverage', 'dist', 'node_modules', 'vendor', '.next', '.venv', 'venv', '__pycache__']);
const tools = [
  {
    type: 'function',
    name: 'testLogTool',
    description: 'Inspect the CI logs supplied by the user and return the failure lines with nearby context.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'codeSearchTool',
    description: 'Search source and documentation files in the current workspace for a literal string.',
    strict: true,
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'A short literal code-search string.' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
];

function searchSource(query) {
  const matches = [];
  const root = process.cwd();
  const visit = (directory) => {
    if (matches.length >= MAX_SEARCH_OUTPUT) return;
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (matches.length >= MAX_SEARCH_OUTPUT) break;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) visit(path.join(directory, entry.name));
        continue;
      }
      const extension = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(extension)) continue;
      const filePath = path.join(directory, entry.name);
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        if (content.includes(query)) {
          matches.push(path.relative(root, filePath));
        }
      } catch {
        // Ignore unreadable files.
      }
    }
  };
  visit(root);
  return matches.slice(0, MAX_SEARCH_FILES).join('\n') || 'No matching source files found.';
}

module.exports = async function diagnose(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Only POST requests are supported.' });
  }

  const authorization = req.headers?.authorization;
  const sessionToken = typeof authorization === 'string'
    ? authorization.match(/^Bearer\s+(.+)$/i)?.[1].trim()
    : '';
  if (!sessionToken) {
    return res.status(401).json({ error: 'Authentication is required.' });
  }

  const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
  const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({ error: 'The server is missing its Supabase configuration.' });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: authData, error: authError } = await supabase.auth.getUser(sessionToken);
  if (authError || !authData?.user) {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }

  const logs = typeof req.body?.logs === 'string'
    ? req.body.logs.slice(0, MAX_LOG_LENGTH)
    : '';
  if (!logs.trim()) {
    return res.status(400).json({ error: 'CI logs are required.' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'The server is missing its OpenAI API key.' });
  }

  try {
    const socket = new ResponsesWS({ apiKey });
    void new OpenAI({ apiKey });
    let previousResponseId = null;
    const result = await new Promise((resolve, reject) => {
      const finish = (value) => {
        socket.close();
        resolve(value);
      };
      const fail = (error) => {
        socket.close();
        reject(error);
      };

      socket.on('event', (event) => {
        if (event.type === 'error') {
          fail(new Error(event.error?.message || 'OpenAI returned an error.'));
          return;
        }
        if (event.type !== 'response.completed') {
          return;
        }
        console.log('response.completed');
        const output = event.response?.output || [];
        const functionCalls = output.filter((item) => item.type === 'function_call');
        if (functionCalls.length) {
          previousResponseId = event.response.id;
          const toolResults = functionCalls.map((call) => {
            let toolOutput = '';
            if (call.name === 'testLogTool') {
              toolOutput = logs;
            } else if (call.name === 'codeSearchTool') {
              let query = '';
              try {
                query = JSON.parse(call.arguments || '{}').query || '';
              } catch {
                query = '';
              }
              toolOutput = searchSource(query);
            }
            return {
              type: 'function_call_output',
              call_id: call.call_id,
              output: toolOutput,
            };
          });
          socket.send({
            type: 'response.create',
            previous_response_id: previousResponseId,
            model: MODEL,
            store: false,
            tools,
            input: toolResults,
          });
          return;
        }
        const text = output
          .filter((item) => item.type === 'message')
          .flatMap((item) => item.content || [])
          .filter((item) => item.type === 'output_text')
          .map((item) => item.text)
          .join('\n')
          .trim();
        if (!text) {
          fail(new Error('OpenAI returned an empty diagnosis.'));
          return;
        }
        finish(text);
      });

      socket.send({
        type: 'response.create',
        model: MODEL,
        store: false,
        tools,
        input: [{
          role: 'user',
          content: `Diagnose this CI failure and suggest concrete fixes:\n\n${logs}`,
        }],
      });
    });
    return res.status(200).json({ output_text: result });
  } catch (error) {
    console.error(error);
    return res.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to diagnose the CI failure.',
    });
  }
};
