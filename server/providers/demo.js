export async function reconstructDemo({ files, shopName, onProgress }) {
  const steps = [
    [25, 'Extracting multi-view keypoints & perspective lines...'],
    [55, 'Estimating interior room bounds, shelves & counter layout...'],
    [85, 'Projecting shop photo textures onto 3D interior mesh...'],
  ];

  for (const [pct, message] of steps) {
    onProgress(pct, message);
    await new Promise((r) => setTimeout(r, 450));
  }

  onProgress(100, '3D shop interior ready');
  return {
    mode: 'demo',
    shopName: shopName || 'My Shop Interior',
    photoUrls: files.map((f) => f.publicUrl),
  };
}
