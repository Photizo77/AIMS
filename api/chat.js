// api/chat.js
// ============================================================
// VERCEL FUNCTION — secure proxy for all 4 AI providers.
// (Vercel convention: api/*.js serves /api/*)
// Env keys (set in Vercel): ANTHROPIC_API_KEY, OPENAI_API_KEY,
// DEEPSEEK_API_KEY, QWEN_API_KEY
// ============================================================

import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { requireAimsUser, rateLimit } from './_auth.js';

const ALLOWED_MODELS = new Set(['claude-sonnet-5-5', 'claude-haiku-5-5', 'gpt-4o-mini', 'deepseek-chat', 'qwen-plus']);
// AIMS runs on DeepSeek: Claude ids (including ones saved in browsers) are answered by DeepSeek.
const LEGACY_MODELS = {
  'claude-sonnet-4-20250514': 'deepseek-chat',
  'claude-sonnet-5-5': 'deepseek-chat',
  'claude-haiku-5-5': 'deepseek-chat',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  // Only signed-in AIMS staff may spend the AI provider keys.
  const caller = await requireAimsUser(req, res);
  if (!caller) return;
  if (!rateLimit(res, `chat:${caller.id}`, 30, 60_000)) return;

  try {
    const { messages, systemPrompt } = req.body || {};
    // Retired model ids saved in browsers are mapped to their current replacement.
    const model = LEGACY_MODELS[req.body?.model] || req.body?.model;

    if (!Array.isArray(messages) || !model) {
      res.status(400).json({ error: 'Missing messages or model' });
      return;
    }
    // Callers may only pick from the models the app offers, so nobody can
    // run up the bill by requesting the most expensive model available.
    if (!ALLOWED_MODELS.has(model)) {
      res.status(400).json({ error: 'Model not allowed' });
      return;
    }

    let reply = '';

    // ─── CLAUDE ───
    if (model.startsWith('claude')) {
      const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const response = await anthropic.messages.create({
        model,
        max_tokens: 8000,
        system: systemPrompt || 'You are a helpful grant writing assistant for Ardhi.',
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
      });
      if (response.stop_reason === 'refusal') {
        res.status(422).json({ error: 'The model declined this request.' });
        return;
      }
      // Current models can return thinking blocks before the text: keep only text.
      reply = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    }

    // ─── OPENAI (ChatGPT) ───
    else if (model.startsWith('gpt')) {
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const completion = await openai.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt || 'You are a helpful grant writing assistant for Ardhi.' },
          ...messages,
        ],
      });
      reply = completion.choices[0].message.content;
    }

    // ─── DEEPSEEK (OpenAI-compatible) ───
    else if (model.startsWith('deepseek')) {
      const deepseek = new OpenAI({
        apiKey: process.env.DEEPSEEK_API_KEY,
        baseURL: 'https://api.deepseek.com',
      });
      const completion = await deepseek.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt || 'You are a helpful grant writing assistant for Ardhi.' },
          ...messages,
        ],
      });
      reply = completion.choices[0].message.content;
    }

    // ─── QWEN (OpenAI-compatible via DashScope) ───
    else if (model.startsWith('qwen')) {
      const qwen = new OpenAI({
        apiKey: process.env.QWEN_API_KEY,
        baseURL: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      });
      const completion = await qwen.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt || 'You are a helpful grant writing assistant for Ardhi.' },
          ...messages,
        ],
      });
      reply = completion.choices[0].message.content;
    }

    else {
      res.status(400).json({ error: 'Unknown model' });
      return;
    }

    res.status(200).json({ reply });
  } catch (err) {
    console.error('AI Function Error:', err);
    res.status(500).json({ error: err.message || 'Internal error' });
  }
}
