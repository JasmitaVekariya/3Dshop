import fs from 'node:fs/promises';
import path from 'node:path';

async function fileToDataUri(filePath) {
  const buf = await fs.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase() === '.png' ? 'png' : 'jpeg';
  return `data:image/${ext};base64,${buf.toString('base64')}`;
}

export async function reconstructWithFal({ files, jobId, modelsDir, onProgress }) {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) throw new Error('FAL_KEY is not configured');

  onProgress(20, 'Encoding shop photos for Fal.ai TRELLIS...');
  const imageUrls = await Promise.all(files.slice(0, 4).map((f) => fileToDataUri(f.path)));

  onProgress(35, 'Queueing multi-view TRELLIS 3D job...');
  const submitRes = await fetch('https://queue.fal.run/fal-ai/trellis/multi', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Key ${apiKey}`,
    },
    body: JSON.stringify({
      image_urls: imageUrls,
      ss_guidance_strength: 7.5,
      slat_guidance_strength: 3,
      mesh_simplify: 0.95,
      texture_size: 1024,
    }),
  });

  if (!submitRes.ok) {
    const text = await submitRes.text();
    throw new Error(`Fal.ai submission failed (${submitRes.status}): ${text}`);
  }

  const queueData = await submitRes.json();
  const statusUrl = queueData.status_url;
  const responseUrl = queueData.response_url;

  for (let attempt = 0; attempt < 90; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const pollRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${apiKey}` },
    });
    if (!pollRes.ok) continue;

    const statusData = await pollRes.json();
    onProgress(Math.min(90, 45 + attempt), `Fal.ai TRELLIS status: ${statusData.status}...`);

    if (statusData.status === 'COMPLETED') {
      const resultRes = await fetch(responseUrl, {
        headers: { Authorization: `Key ${apiKey}` },
      });
      const resultData = await resultRes.json();
      const glbUrl = resultData.model_mesh?.url;
      if (!glbUrl) throw new Error('Fal.ai completed without model_mesh.url');

      onProgress(95, 'Downloading generated .glb model...');
      const modelRes = await fetch(glbUrl);
      if (!modelRes.ok) throw new Error('Failed to download Fal.ai .glb model');

      const outName = `${jobId}.glb`;
      const outPath = path.join(modelsDir, outName);
      await fs.writeFile(outPath, Buffer.from(await modelRes.arrayBuffer()));
      return { mode: 'glb', modelUrl: `/api/models/${outName}` };
    }

    if (statusData.status === 'FAILED') {
      throw new Error('Fal.ai TRELLIS reconstruction failed');
    }
  }

  throw new Error('Fal.ai reconstruction timed out');
}
