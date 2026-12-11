// @ts-nocheck
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
const RETRY_DELAYS_MS = [500, 1200];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseJsonSafely(raw: string): Record<string, any> {
  const cleaned = String(raw || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('Model did not return valid JSON.');
  }
}

async function callGeminiWithRetry(
  apiKey: string,
  model: string,
  prompt: string,
  imageBase64: string
) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
  };

  if (model.startsWith('gemini-3.8')) {
    generationConfig.thinkingConfig = {
      thinkingLevel: 'LOW',
    };
  }

  let lastResult = { ok: false, status: 503, rawText: 'Service unavailable' };

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: 'image/jpeg',
                  data: imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig,
      }),
    });

    const rawText = await res.text();
    lastResult = { ok: res.ok, status: res.status, rawText };

    if (res.ok) {
      return lastResult;
    }

    const isTransient = res.status === 503 || res.status === 429;
    if (!isTransient || attempt === RETRY_DELAYS_MS.length) {
      break;
    }

    await sleep(RETRY_DELAYS_MS[attempt]);
  }

  return lastResult;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { imageBase64, expectedSpecies } = await req.json();

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return new Response(
        JSON.stringify({
          isPet: false,
          species: '',
          detectedAnimal: '',
          reason: 'No image data received.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          isPet: false,
          species: '',
          detectedAnimal: '',
          reason: 'GEMINI_API_KEY is not configured.',
        }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '').trim();

    const prompt = `Determine if this image shows a real live pet or companion animal of any kind (such as a dog, cat, rabbit, hamster, guinea pig, bird, parrot, turtle, tortoise, fish, ferret, chinchilla, hedgehog, lizard, snake, or any other pet animal).${
      expectedSpecies
        ? ` Current user-selected species hint (do not reject if different, just identify what you actually see): "${expectedSpecies}".`
        : ''
    } Respond ONLY with valid JSON:
{
  "isPet": boolean,
  "species": string,
  "detectedAnimal": string,
  "reason": string
}
Guidelines:
- "isPet": true only if the image clearly shows a real live pet or animal (reject memes, cartoons/drawings, stuffed animals/toys, dead animals, inanimate objects, or photos with no live animal).
- "species": the specific common species name for whichever live animal is shown (for example "Dog", "Cat", "Rabbit", "Hamster", "Guinea Pig", "Bird", "Turtle", "Fish", "Ferret", "Chinchilla", "Lizard", "Snake", etc.). Use "" if "isPet" is false. Do NOT include breed names.
- "detectedAnimal": short species label matching "species". Use "" if "isPet" is false.`;

    let lastFailure = { status: 503, rawText: 'Gemini service temporarily unavailable.' };
    let geminiJson: any = null;

    for (const model of MODELS) {
      const attempt = await callGeminiWithRetry(apiKey, model, prompt, cleanBase64);
      if (attempt.ok) {
        geminiJson = parseJsonSafely(attempt.rawText);
        break;
      }
      lastFailure = { status: attempt.status, rawText: attempt.rawText };
      if (attempt.status !== 404 && attempt.status !== 503) {
        break;
      }
    }

    if (!geminiJson) {
      const friendlyReason =
        lastFailure.status === 503
          ? 'Photo verification is temporarily busy. Please try selecting the photo again in a moment.'
          : `Gemini API error (${lastFailure.status}): ${lastFailure.rawText.slice(0, 200)}`;

      return new Response(
        JSON.stringify({
          isPet: false,
          species: '',
          detectedAnimal: '',
          reason: friendlyReason,
        }),
        {
          status: lastFailure.status === 503 ? 503 : 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const parts = geminiJson?.candidates?.[0]?.content?.parts || [];
    const jsonPart =
      parts.find((p: any) => typeof p?.text === 'string' && !p?.thought) || parts[0];
    const responseText = typeof jsonPart?.text === 'string' ? jsonPart.text : '{}';
    const parsed = parseJsonSafely(responseText);

    const isPet = Boolean(parsed.isPet);
    const rawSpecies = String(parsed.species || parsed.detectedAnimal || '').trim();
    const detectedSpecies = isPet ? rawSpecies : '';

    return new Response(
      JSON.stringify({
        isPet,
        species: detectedSpecies,
        detectedAnimal: detectedSpecies,
        reason:
          parsed.reason ||
          (isPet ? 'Pet detected.' : 'No live pet detected in photo.'),
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        isPet: false,
        species: '',
        detectedAnimal: '',
        reason: err?.message || 'Unexpected Edge Function error.',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});