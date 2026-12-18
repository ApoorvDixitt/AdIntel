// Client for Jev, TypeSafe's decision model ("System One" model), the engine the original runs on.
// Evidence: the author named it; every analysis cost the original reports equals input tokens x $0.042 per million
// (jev-1.14's input price, output free); rows carry Choice/Score/Noul-shaped fields. See docs/REVERSE_ENGINEERING.md §4.
//
// Two wire formats share one request body {model, state, questions}:
//   OpenRouter Decisions API  POST https://openrouter.ai/api/v1/decisions   (usage.cost in USD)
//   TypeSafe System One API   POST https://api.typesafe.ai/v1/systemone     (no cost field; priced from input tokens)
import { config } from '../config.js';
import { decideOffline } from './offline.js';

export class DecisionError extends Error {
  constructor(message, { status, retryable = false } = {}) {
    super(message);
    this.name = 'DecisionError';
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function post(body, signal) {
  const res = await fetch(config.decisionsUrl, {
    method: 'POST',
    signal: signal || AbortSignal.timeout(60_000),
    headers: { authorization: `Bearer ${config.decisionsKey}`, 'content-type': 'application/json', 'x-title': 'AdIntel' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const detail = json?.error?.message || (typeof json?.detail === 'string' ? json.detail : JSON.stringify(json?.detail || '')) || text.slice(0, 200);
    throw new DecisionError(`Decision request failed (HTTP ${res.status}): ${detail}`, {
      status: res.status, retryable: res.status === 429 || res.status >= 500,
    });
  }
  if (!json?.answers) throw new DecisionError('Decision response had no answers');
  return json;
}

/**
 * Ask every question in `questions` about `state` in one request.
 * Returns {answers, model, inputTokens, cost}. Throws DecisionError; a failed call is never turned into an answer.
 */
export async function decide({ state, questions }, { signal } = {}) {
  if (config.decisionsProvider === 'offline') return decideOffline({ state, questions });
  const body = { model: config.decisionsModel, state, questions };
  for (let attempt = 0; ; attempt++) {
    try {
      const json = await post(body, signal);
      const missing = Object.keys(questions).filter(k => !json.answers[k]);
      if (missing.length) throw new DecisionError(`Decision response is missing answers for: ${missing.join(', ')}`);
      const inputTokens = json.usage?.input_tokens ?? 0;
      const cost = typeof json.usage?.cost === 'number' ? json.usage.cost : inputTokens * config.usdPerMillionInput / 1e6;
      return { answers: json.answers, model: json.model, inputTokens, cost };
    } catch (e) {
      const retryable = e.retryable || e.name === 'TimeoutError';
      if (!retryable || attempt >= 2 || signal?.aborted) throw e instanceof DecisionError ? e : new DecisionError(e.message);
      await sleep(800 * 2 ** attempt);
    }
  }
}
