export const demoModels = [
  { key: 'gpt-5', id: 'gpt-5', name: 'GPT-5' },
  { key: 'claude-sonnet', id: 'claude-sonnet', name: 'Claude Sonnet' },
  { key: 'gemini-flash', id: 'gemini-flash', name: 'Gemini Flash' },
  { key: 'qwen-coder', id: 'qwen2.5-coder:7b-instruct', name: 'Qwen Coder', local: true },
  { key: 'llama-3.2', id: 'llama3.2:3b-instruct', name: 'Llama 3.2', local: true },
  { key: 'deepseek-r1', id: 'deepseek-r1', name: 'DeepSeek R1' },
]

export const demoSettings = { maxOutput: 2048, autoTeam: false, paidCap: null, tokenCap: 0 }
export const demoTotals = { tokens: 0, cost: 0, unknown: 0 }
export const demoHost = { total: Infinity, free: Infinity }

export function selectionOptions(prompt, models, task) {
  return {
    models,
    settings: demoSettings,
    messages: [{ role: 'user', content: prompt }],
    task,
    totals: demoTotals,
    host: demoHost,
    // This preview always offers a single recommendation, even for a compare request.
    text: '',
  }
}
