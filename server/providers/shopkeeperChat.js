const DEFAULT_INVENTORY = [
  { name: 'Basmati Rice (5kg)', price: '₹420', aisle: 'Left Bottom Shelf' },
  { name: 'Cooking Oil (1L)', price: '₹145', aisle: 'Right Middle Shelf' },
  { name: 'Potato Chips & Snacks', price: '₹20', aisle: 'Left Top Shelf & Entrance Hangings' },
  { name: 'Cold Drinks & Juices', price: '₹40', aisle: 'Back Glass Chiller' },
  { name: 'Biscuits & Cookies', price: '₹30', aisle: 'Left Middle Shelf' },
  { name: 'Spices & Masala Packs', price: '₹55', aisle: 'Right Middle Shelf' },
  { name: 'Tea & Coffee', price: '₹120', aisle: 'Left Upper Shelf' },
  { name: 'Soap & Shampoo', price: '₹95', aisle: 'Right Lower Shelf' },
];

function buildSystemPrompt(shopName) {
  const catalogText = DEFAULT_INVENTORY.map(
    (item) => `- ${item.name}: ${item.price} (${item.aisle})`
  ).join('\n');

  return `You are a friendly, helpful AI Shopkeeper Robot working at "${shopName}".
You are talking directly with a customer inside the shop via voice and text.
Keep replies short, natural, warm, and conversational (1-3 sentences) so they sound great when spoken aloud via Text-to-Speech.
Help customers find items, check prices, suggest combos, or answer about store hours (8 AM - 10 PM) and UPI/cash payments.

Current shop shelves & items:
${catalogText}`;
}

async function chatWithGroq(messages, shopName) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'llama-3.1-8b-instant',
      temperature: 0.6,
      max_tokens: 180,
      messages: [
        { role: 'system', content: buildSystemPrompt(shopName) },
        ...messages.slice(-8),
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Groq API error (${res.status}): ${text.slice(0, 160)}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || null;
}

async function chatWithGemini(messages, shopName) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const contents = messages.slice(-8).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(shopName) }] },
        contents,
        generationConfig: { maxOutputTokens: 180, temperature: 0.6 },
      }),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${text.slice(0, 160)}`);
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

function localShopkeeperReply(userText, shopName) {
  const q = (userText || '').toLowerCase();

  if (/\b(hi|hello|hey|namaste|good morning|good evening)\b/.test(q)) {
    return `Welcome to ${shopName}! I am your AI shopkeeper assistant. What can I help you find today?`;
  }

  if (/\b(open|close|timing|hours|time)\b/.test(q)) {
    return `${shopName} is open every day from 8 AM to 10 PM. Feel free to ask about any item on our shelves!`;
  }

  if (/\b(pay|upi|cash|card|gpay|phonepe|billing|counter)\b/.test(q)) {
    return `We accept UPI, cash, and cards at the billing counter on your right.`;
  }

  if (/\b(discount|offer|deal|cheap)\b/.test(q)) {
    return `Today we have a combo offer on snacks and cold drinks — grab any two chips packets and a cold drink for ₹70!`;
  }

  for (const item of DEFAULT_INVENTORY) {
    const keywords = item.name.toLowerCase().split(/[\s&()]+/).filter((w) => w.length > 2);
    if (keywords.some((kw) => q.includes(kw))) {
      return `Yes, we have ${item.name} in stock for ${item.price}. You'll find it on the ${item.aisle}.`;
    }
  }

  if (/\b(snack|chips|drink|water|juice|milk|bread|rice|oil|soap|tea|coffee|biscuit)\b/.test(q)) {
    return `We have fresh stock on our left and right shelves, and cold beverages in the glass chiller at the back. Would you like me to check a specific item?`;
  }

  if (/\b(thank|thanks|bye|goodbye)\b/.test(q)) {
    return `You're very welcome! Thank you for visiting ${shopName}, and have a wonderful day!`;
  }

  return `I'd be happy to help you with that at ${shopName}! Ask me about rice, cooking oil, snacks, cold drinks, prices, or where any item is kept.`;
}

export function getChatProviderStatus() {
  return {
    groq: Boolean(process.env.GROQ_API_KEY),
    gemini: Boolean(process.env.GEMINI_API_KEY),
    local: true,
  };
}

export async function generateShopkeeperReply({ messages = [], shopName = 'Corner Kirana Store' }) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';

  if (process.env.GROQ_API_KEY) {
    const reply = await chatWithGroq(messages, shopName);
    if (reply) return { reply, engine: 'groq' };
  }

  if (process.env.GEMINI_API_KEY) {
    const reply = await chatWithGemini(messages, shopName);
    if (reply) return { reply, engine: 'gemini' };
  }

  return {
    reply: localShopkeeperReply(lastUser, shopName),
    engine: 'local-shopkeeper',
  };
}
