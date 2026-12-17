const KEYS = {
  CHATS: 'emo_conversations_v1',
  SETTINGS: 'emo_settings_v1'
};

export const DEFAULT_SETTINGS = {
  defaultModel: 'auto',
  language: 'auto',
  tone: 'balanced',
  memoryEnabled: true,
  customMemory: ''
};

export class EmoStorage {
  constructor() {
    this.supabase = null;
    this.user = null;
  }

  initSupabase(authConfig) {
    if (authConfig?.enabled && window.supabase && !this.supabase) {
      this.supabase = window.supabase.createClient(authConfig.supabaseUrl, authConfig.supabaseAnonKey);
    }
    return this.supabase;
  }

  async getSessionUser() {
    if (!this.supabase) return null;
    const { data } = await this.supabase.auth.getUser();
    this.user = data?.user || null;
    return this.user;
  }

  loadLocalChats() {
    try {
      const raw = localStorage.getItem(KEYS.CHATS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  saveLocalChats(chats) {
    localStorage.setItem(KEYS.CHATS, JSON.stringify(chats));
  }

  loadLocalSettings() {
    try {
      const raw = localStorage.getItem(KEYS.SETTINGS);
      return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveLocalSettings(settings) {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  }

  async syncFromCloud() {
    if (!this.supabase || !this.user) return null;
    const { data: convs, error } = await this.supabase
      .from('conversations')
      .select('id, title, mode, model, created_at, updated_at, messages(id, role, content, model_used, grounding, created_at)')
      .order('updated_at', { ascending: false });

    if (error || !convs) return null;
    return convs.map((c) => ({
      id: c.id,
      title: c.title,
      mode: c.mode,
      model: c.model,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      messages: (c.messages || [])
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
        .map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          modelUsed: m.model_used,
          grounding: m.grounding || [],
          createdAt: m.created_at
        }))
    }));
  }

  async upsertConversationCloud(conv) {
    if (!this.supabase || !this.user) return;
    await this.supabase.from('conversations').upsert({
      id: conv.id,
      user_id: this.user.id,
      title: conv.title,
      mode: conv.mode,
      model: conv.model,
      updated_at: conv.updatedAt
    });
  }

  async upsertMessageCloud(convId, msg) {
    if (!this.supabase || !this.user) return;
    await this.supabase.from('messages').upsert({
      id: msg.id,
      conversation_id: convId,
      user_id: this.user.id,
      role: msg.role,
      content: msg.content,
      model_used: msg.modelUsed || null,
      grounding: msg.grounding || []
    });
  }

  async deleteConversationCloud(convId) {
    if (!this.supabase || !this.user) return;
    await this.supabase.from('conversations').delete().eq('id', convId);
  }
}
