import fs from 'node:fs/promises';
import path from 'node:path';

const MESHY_BASE = 'https://api.meshy.ai/openapi/v1';

async function fileToDataUri(filePath) {
  const buf = await fs.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase() === '.png' ? 'png' : 'jpeg';
  return `data:image/${ext};base64,${buf.toString('base64')}`;
}

export async function reconstructWithMeshy({ files, jobId, modelsDir, onProgress }) {
  const apiKey = process.env.MESHY_API_KEY;
  if (!apiKey) throw new Error('MESHY_API_KEY is not configured');

  onProgress(20, 'Preparing shop photos for Meshy AI...');
  const imageUrls = await Promise.all(files.slice(0, 4).map((f) => fileToDataUri(f.path)));

  onProgress(35, 'Submitting multi-image 3D task to Meshy...');
  const res = await fetch(`${MESHY_BASE}/multi-image-to-3d`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      image_urls: imageUrls,
      should_texture: true,
      enable_pbr: true,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Meshy task creation failed (${res.status}): ${text}`);
  }

  const { result: taskId } = await res.json();
  if (!taskId) throw new Error('Meshy did not return a task ID');

  for (let attempt = 0; attempt < 90; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const pollRes = await fetch(`${MESHY_BASE}/multi-image-to-3d/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!pollRes.ok) continue;

    const task = await pollRes.json();
    const pct = Math.min(90, 40 + Math.round((task.progress || 0) * 0.5));
    onProgress(pct, `Meshy generating 3D shop geometry (${task.progress || 0}%)...`);

    if (task.status === 'SUCCEEDED') {
      const glbUrl = task.model_urls?.glb;
      if (!glbUrl) throw new Error('Meshy succeeded without a .glb URL');

      onProgress(95, 'Downloading generated .glb model...');
      const modelRes = await fetch(glbUrl);
      if (!modelRes.ok) throw new Error('Failed to download Meshy .glb model');

      const outName = `${jobId}.glb`;
      const outPath = path.join(modelsDir, outName);
      await fs.writeFile(outPath, Buffer.from(await modelRes.arrayBuffer()));
      return { mode: 'glb', modelUrl: `/api/models/${outName}` };
    }

    if (task.status === 'FAILED' || task.status === 'EXPIRED') {
      throw new Error(`Meshy task failed: ${task.task_error?.message || task.status}`);
    }
  }

  throw new Error('Meshy reconstruction timed out');
}
