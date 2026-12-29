import fs from 'node:fs/promises';
import path from 'node:path';

const ANALYZE_PROMPT = `You are a 3D architectural scene analyzer for retail shop interiors.
Analyze this shop interior photo and detect the room dimensions/colors AND every distinct physical object in the shop.

Return ONLY valid JSON matching this exact structure:
{
  "room": {
    "widthMeters": 5.2,
    "heightMeters": 3.1,
    "depthMeters": 7.0,
    "wallColorHex": "#e6dcc8",
    "floorColorHex": "#cfc8bc",
    "ceilingColorHex": "#ece6da"
  },
  "objects": [
    {
      "id": "fridge_1",
      "category": "fridge",
      "label": "Glass-door beverage chiller",
      "box_2d": [320, 290, 620, 390],
      "wall_attachment": "back",
      "modeling_type": "parametric",
      "shelf_tiers": 5,
      "dominant_color": "#94a3b8"
    }
  ]
}

Rules for "objects":
1. "box_2d" MUST be [ymin, xmin, ymax, xmax] normalized from 0 to 1000.
2. "category" MUST be one of: "fridge", "counter", "shelf_unit", "product_group", "chair", "ceiling_fan", "light_panel", "hanging_rack", "table".
3. "wall_attachment" MUST be one of: "left", "right", "back", "floor", "ceiling".
4. "modeling_type" MUST be "image_to_3d" for irregular shapes ("chair", "ceiling_fan") and "parametric" for everything else ("fridge", "counter", "shelf_unit", "product_group", "light_panel", "hanging_rack", "table").
5. Detect ALL visible shelf units (left wall & right wall separately), the billing counter, any glass fridge, hanging snack racks, counter chair, ceiling fans, and ceiling LED light panels.`;

export async function analyzeShopPhoto(filePath) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in .env');
  }

  const buf = await fs.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';

  const models = [
    'gemini-3.5-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3.5-flash',
    'gemini-3.6-flash',
    'gemini-flash-latest',
  ];
  let data = null;
  let lastError = '';

  for (const model of models) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    let res;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: ANALYZE_PROMPT },
                  {
                    inlineData: {
                      mimeType,
                      data: buf.toString('base64'),
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json',
            },
          }),
        }
      );
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      lastError = `Gemini Vision API (${model}) timeout/network error: ${fetchErr.message}`;
      continue;
    }
    clearTimeout(timeoutId);

    if (res.ok) {
      data = await res.json();
      break;
    }

    const errText = await res.text();
    lastError = `Gemini Vision API (${model}) error (${res.status}): ${errText.slice(0, 220)}`;
    if (res.status !== 404 && res.status !== 503 && res.status !== 429) {
      throw new Error(lastError);
    }
  }

  if (!data) {
    throw new Error(lastError || 'All Gemini Vision models are currently unavailable');
  }
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Gemini Vision API returned an empty response');
  }

  const parsed = JSON.parse(rawText);
  const objects = Array.isArray(parsed.objects) ? parsed.objects : [];

  return {
    room: {
      widthMeters: Number(parsed.room?.widthMeters) || 5.2,
      heightMeters: Number(parsed.room?.heightMeters) || 3.1,
      depthMeters: Number(parsed.room?.depthMeters) || 7.0,
      wallColorHex: parsed.room?.wallColorHex || '#e6dcc8',
      floorColorHex: parsed.room?.floorColorHex || '#cfc8bc',
      ceilingColorHex: parsed.room?.ceilingColorHex || '#ece6da',
    },
    objects: objects
      .filter((o) => Array.isArray(o.box_2d) && o.box_2d.length === 4)
      .map((o, idx) => {
        const [ymin, xmin, ymax, xmax] = o.box_2d.map((n) =>
          Math.min(1000, Math.max(0, Number(n) || 0))
        );
        return {
          id: o.id || `obj_${idx + 1}`,
          category: o.category || 'product_group',
          label: o.label || o.category || 'Shop Object',
          box_2d: [ymin, xmin, ymax, xmax],
          box_norm: [ymin / 1000, xmin / 1000, ymax / 1000, xmax / 1000],
          wall_attachment: o.wall_attachment || 'floor',
          modeling_type: o.modeling_type || 'parametric',
          shelf_tiers: Number(o.shelf_tiers) || 4,
          dominant_color: o.dominant_color || '#cbd5e1',
        };
      }),
  };
}
