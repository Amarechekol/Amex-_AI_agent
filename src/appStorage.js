export const STORAGE_KEY = 'hf-playground-conversations';
export const TOKEN_STORAGE_KEY = 'hf-api-token';

export function makeChat() {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: 'New conversation',
    messages: [],
    updatedAt: Date.now(),
  };
}

export function loadChats(storage = window.localStorage) {
  let serialized;
  try {
    serialized = storage.getItem(STORAGE_KEY);
  } catch {
    return { chats: [], error: 'Saved conversations are unavailable in this browser.' };
  }

  if (!serialized) return { chats: [], error: '' };

  try {
    const saved = JSON.parse(serialized);
    const valid = Array.isArray(saved) && saved.every((chat) =>
      chat &&
      typeof chat.id === 'string' &&
      typeof chat.title === 'string' &&
      typeof chat.updatedAt === 'number' &&
      Array.isArray(chat.messages) &&
      chat.messages.every((message) =>
        message &&
        typeof message.id === 'string' &&
        ['user', 'assistant'].includes(message.role) &&
        typeof message.content === 'string'));

    return valid
      ? { chats: saved, error: '' }
      : { chats: [], error: 'Saved conversations were invalid and could not be loaded.' };
  } catch {
    return { chats: [], error: 'Saved conversations were invalid and could not be loaded.' };
  }
}

export function loadApiToken(storage = window.localStorage) {
  try {
    return storage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}
