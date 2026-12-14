const fs = require('fs');
const { test, expect } = require('@playwright/test');

/* Export downloads are stored (uncompressed) ZIP files; parse them without an
 * extra dependency. */
function readStoredZip(buffer) {
  const files = {};
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const method = buffer.readUInt16LE(offset + 8);
    const size = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    expect(method).toBe(0);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8');
    const start = offset + 30 + nameLength + extraLength;
    files[name] = buffer.subarray(start, start + size);
    offset = start + size;
  }
  return files;
}

function parseObj(objText) {
  const parts = [];
  let current = null;
  for (const line of objText.split('\n')) {
    if (line.startsWith('o ')) {
      current = { name: line.slice(2).trim(), vertices: [], faces: [] };
      parts.push(current);
    } else if (line.startsWith('v ') && current) {
      current.vertices.push(line.split(/\s+/).slice(1, 4).map(Number));
    } else if (line.startsWith('f ') && current) {
      current.faces.push(line.split(/\s+/).slice(1, 4).map(token => Number(token.split('/')[0])));
    }
  }
  return parts;
}

const GLB_COMPONENTS = {
  5120: { size: 1, read: (buffer, offset) => buffer.readInt8(offset) },
  5121: { size: 1, read: (buffer, offset) => buffer.readUInt8(offset) },
  5122: { size: 2, read: (buffer, offset) => buffer.readInt16LE(offset) },
  5123: { size: 2, read: (buffer, offset) => buffer.readUInt16LE(offset) },
  5125: { size: 4, read: (buffer, offset) => buffer.readUInt32LE(offset) },
  5126: { size: 4, read: (buffer, offset) => buffer.readFloatLE(offset) },
};
const GLB_TYPE_SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readGlb(buffer) {
  expect(buffer.subarray(0, 4).toString('ascii')).toBe('glTF');
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  const binLength = buffer.readUInt32LE(20 + jsonLength);
  const bin = buffer.subarray(28 + jsonLength, 28 + jsonLength + binLength);

  const accessor = index => {
    const acc = json.accessors[index];
    const view = json.bufferViews[acc.bufferView];
    const component = GLB_COMPONENTS[acc.componentType];
    const comps = GLB_TYPE_SIZES[acc.type];
    const start = (view.byteOffset || 0) + (acc.byteOffset || 0);
    const stride = view.byteStride || component.size * comps;
    const rows = [];
    for (let i = 0; i < acc.count; i++) {
      const row = [];
      for (let c = 0; c < comps; c++) {
        row.push(component.read(bin, start + i * stride + c * component.size));
      }
      rows.push(row);
    }
    return rows;
  };

  return { json, accessor };
}

function flipBoneName(name) {
  if (name.startsWith('L_')) return 'R_' + name.slice(2);
  if (name.startsWith('R_')) return 'L_' + name.slice(2);
  return name;
}

function parsePmx(buffer) {
  expect(buffer.subarray(0, 4).toString('ascii')).toBe('PMX ');
  let offset = 4;
  const f32 = () => { const v = buffer.readFloatLE(offset); offset += 4; return v; };
  const u8 = () => buffer.readUInt8(offset++);
  const u16 = () => { const v = buffer.readUInt16LE(offset); offset += 2; return v; };
  const u32 = () => { const v = buffer.readUInt32LE(offset); offset += 4; return v; };
  const i32 = () => { const v = buffer.readInt32LE(offset); offset += 4; return v; };
  const str = () => {
    const bytes = u32();
    const value = buffer.subarray(offset, offset + bytes).toString('utf16le');
    offset += bytes;
    return value;
  };
  const indexReader = size => {
    if (size === 1) return () => buffer.readUInt8(offset++);
    if (size === 2) return () => { const v = buffer.readUInt16LE(offset); offset += 2; return v; };
    return () => buffer.readUInt32LE((offset += 4) - 4);
  };
  const signedIndexReader = size => {
    if (size === 1) return () => buffer.readInt8(offset++);
    if (size === 2) return () => { const v = buffer.readInt16LE(offset); offset += 2; return v; };
    return () => buffer.readInt32LE((offset += 4) - 4);
  };

  const version = f32();
  u8(); // flags
  u8(); // encoding (UTF-16LE)
  const addUv = u8();
  const vertexIndexSize = u8();
  const textureIndexSize = u8();
  u8(); // material index size
  const boneIndexSize = u8();
  u8(); // morph index size
  u8(); // rigid body index size
  for (let i = 0; i < 4; i++) str();

  const readVertexIndex = indexReader(vertexIndexSize);
  const readTextureIndex = indexReader(textureIndexSize);
  const readBoneIndex = indexReader(boneIndexSize);

  const vertexCount = u32();
  const vertices = [];
  for (let i = 0; i < vertexCount; i++) {
    const pos = [f32(), f32(), f32()];
    f32(); f32(); f32(); // normal
    f32(); f32(); // uv
    for (let k = 0; k < addUv; k++) { f32(); f32(); f32(); f32(); }
    const weightType = u8();
    let bones;
    let weights;
    if (weightType === 0) {
      bones = [readBoneIndex()];
      weights = [1];
    } else if (weightType === 1) {
      bones = [readBoneIndex(), readBoneIndex()];
      const w = f32();
      weights = [w, 1 - w];
    } else if (weightType === 2 || weightType === 4) {
      bones = [readBoneIndex(), readBoneIndex(), readBoneIndex(), readBoneIndex()];
      weights = [f32(), f32(), f32(), f32()];
    } else if (weightType === 3) {
      bones = [readBoneIndex(), readBoneIndex()];
      const w = f32();
      weights = [w, 1 - w];
      for (let k = 0; k < 9; k++) f32();
    } else {
      throw new Error('Unsupported PMX weight type ' + weightType);
    }
    f32(); // edge scale
    vertices.push({ pos, bones, weights });
  }

  const faceIndexCount = u32();
  const faces = [];
  for (let i = 0; i < faceIndexCount; i++) faces.push(readVertexIndex());

  const textureCount = u32();
  const textures = [];
  for (let i = 0; i < textureCount; i++) textures.push(str());

  const materialCount = u32();
  const materials = [];
  for (let i = 0; i < materialCount; i++) {
    const name = str();
    str(); // English name
    const diffuse = [f32(), f32(), f32(), f32()];
    f32(); f32(); f32(); // specular
    f32(); // shininess
    f32(); f32(); f32(); // ambient
    u8(); // flags
    for (let k = 0; k < 4; k++) f32(); // edge colour
    f32(); // edge size
    const texture = readTextureIndex();
    readTextureIndex(); // sphere texture
    u8(); // sphere mode
    const toonFlag = u8();
    if (toonFlag === 1) u8(); else readTextureIndex();
    str(); // memo
    const faceVertexCount = u32();
    materials.push({ name, diffuse, texture, faceVertexCount });
  }

  const boneCount = u32();
  const bones = [];
  for (let i = 0; i < boneCount; i++) {
    const name = str();
    str(); // English name
    f32(); f32(); f32(); // position
    signedIndexReader(boneIndexSize)(); // parent
    u32(); // layer
    const flags = u16();
    if (flags & 0x0001) readBoneIndex(); else { f32(); f32(); f32(); }
    if (flags & 0x0020) {
      readBoneIndex(); // IK target
      u32(); // loop
      f32(); // limit
      const linkCount = u32();
      for (let l = 0; l < linkCount; l++) {
        readBoneIndex();
        if (u8()) for (let k = 0; k < 6; k++) f32();
      }
    }
    bones.push(name);
  }

  return { version, vertices, faces, textures, materials, bones };
}

async function downloadExport(page, selector) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.click(selector),
  ]);
  const filePath = await download.path();
  const buffer = await fs.promises.readFile(filePath);
  await expect(page.locator(selector)).toBeEnabled();
  return buffer;
}

test('OBJ, GLB and PMX exports contain the mirrored half and no shadow copies', async ({ page }) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/index.html?lang=en&shading=project');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);
  await page.locator('.wiki-cat-btn[data-cat="horn"]').click();
  await page.locator('.wiki-icon-btn[title="Horn AP06Tassel"]').click();
  await expect.poll(async () => page.evaluate(() => {
    const group = window.__outfitGroup;
    return group.children.filter(
      child => child.userData && child.userData.slotKey === 'horn'
    ).length;
  })).toBe(2);

  const scene = await page.evaluate(() => {
    const group = window.__outfitGroup;
    let shadowMarked = 0;
    group.traverse(object => {
      if (object.isMesh && object.userData && object.userData.shadowStandIn) shadowMarked++;
    });
    return {
      shadowCount: window.__shadowCount,
      shadowMarked,
      exportedNames: expCollectParts().map(mesh => mesh.name),
    };
  });
  expect(scene.shadowCount).toBeGreaterThan(0);
  expect(scene.shadowMarked).toBe(scene.shadowCount);
  expect(scene.exportedNames).toEqual(['body', 'hair', 'horn', 'horn__mirror']);

  /* ---------- OBJ + MTL zip ---------- */
  const objFiles = readStoredZip(await downloadExport(page, '#btnExportObj'));
  expect(Object.keys(objFiles).sort()).toEqual(['model.mtl', 'model.obj', 'tex0.png', 'tex1.png']);
  const objText = objFiles['model.obj'].toString('utf8');
  const mtlText = objFiles['model.mtl'].toString('utf8');
  const objParts = parseObj(objText);
  expect(objParts.map(part => part.vertices.length)).toEqual([1882, 430, 249, 249]);
  expect(objParts[2].faces.length).toBe(objParts[3].faces.length);
  expect((mtlText.match(/^newmtl /gm) || []).length).toBe(4);
  // Invisible shadow stand-ins used to leak into the MTL as fully transparent
  // materials with duplicated geometry.
  expect(mtlText).not.toMatch(/^d 0$/m);
  expect(mtlText).not.toMatch(/^Tr 1$/m);
  const rangeX = vertices => [
    Math.min(...vertices.map(v => v[0])),
    Math.max(...vertices.map(v => v[0])),
  ];
  const [oaMin, oaMax] = rangeX(objParts[2].vertices);
  const [obMin, obMax] = rangeX(objParts[3].vertices);
  expect((oaMax < 0 && obMin > 0) || (obMax < 0 && oaMin > 0)).toBe(true);
  expect(Math.abs((oaMax - oaMin) - (obMax - obMin))).toBeLessThan(0.012);

  /* ---------- Skinned GLB ---------- */
  const glb = readGlb(await downloadExport(page, '#btnExportGlb'));
  expect(glb.json.meshes.length).toBe(4);
  expect(glb.json.skins.length).toBe(4);
  expect(glb.json.materials.length).toBe(2);
  for (const material of glb.json.materials) {
    expect(material.pbrMetallicRoughness.baseColorFactor[3]).toBe(1);
    expect(material.alphaMode).toBe('OPAQUE');
  }
  const meshNodes = glb.json.nodes.filter(node => node.mesh !== undefined);
  expect(meshNodes.length).toBe(4);
  expect(meshNodes.every(node => node.skin !== undefined)).toBe(true);
  const hornMeshes = meshNodes
    .map(node => ({ node, primitive: glb.json.meshes[node.mesh].primitives[0] }))
    .filter(({ primitive }) => glb.json.accessors[primitive.attributes.POSITION].count === 249);
  expect(hornMeshes.length).toBe(2);
  const hornData = hornMeshes.map(({ node, primitive }) => {
    const attrs = primitive.attributes;
    const skin = glb.json.skins[node.skin];
    const jointNames = skin.joints.map(joint => glb.json.nodes[joint].name);
    const weightsByVertex = glb.accessor(attrs.WEIGHTS_0).map((weights, i) => {
      const joints = glb.accessor(attrs.JOINTS_0)[i];
      return weights
        .map((weight, k) => ({ name: jointNames[joints[k]], weight }))
        .filter(entry => entry.weight > 1e-4)
        .map(entry => [entry.name, Math.round(entry.weight * 1e4) / 1e4])
        .sort((a, b) => a[0].localeCompare(b[0]));
    });
    return {
      positions: glb.accessor(attrs.POSITION),
      indices: glb.accessor(primitive.indices).map(index => index[0]),
      weightsByVertex,
    };
  });
  for (let i = 0; i < 249; i++) {
    const a = hornData[0].positions[i];
    const b = hornData[1].positions[i];
    expect(Math.abs(a[0] + b[0])).toBeLessThan(1e-5);
    expect(Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])).toBeLessThan(1e-5);
  }
  expect(hornData[1].indices.slice(0, 3)).toEqual([
    hornData[0].indices[0],
    hornData[0].indices[2],
    hornData[0].indices[1],
  ]);
  let glbSwapped = 0;
  let glbLeftBonesSeen = false;
  let glbRightBonesSeen = false;
  for (let i = 0; i < 249; i++) {
    const original = hornData[0].weightsByVertex[i];
    const mirrored = hornData[1].weightsByVertex[i];
    for (const [name] of original) if (name.startsWith('L_')) glbLeftBonesSeen = true;
    for (const [name] of mirrored) if (name.startsWith('R_')) glbRightBonesSeen = true;
    const flipped = original
      .map(([name, weight]) => [flipBoneName(name), weight])
      .sort((a, b) => a[0].localeCompare(b[0]));
    if (JSON.stringify(flipped) === JSON.stringify(mirrored)) glbSwapped++;
  }
  expect(glbLeftBonesSeen).toBe(true);
  expect(glbRightBonesSeen).toBe(true);
  expect(glbSwapped).toBe(249);

  /* ---------- PMX zip ---------- */
  const pmxFiles = readStoredZip(await downloadExport(page, '#btnExportPmx'));
  expect(Object.keys(pmxFiles).sort()).toEqual(['model.pmx', 'tex0.png', 'tex1.png']);
  const pmx = parsePmx(pmxFiles['model.pmx']);
  expect(pmx.version).toBeCloseTo(2.0);
  expect(pmx.vertices.length).toBe(1882 + 430 + 249 + 249);
  expect(pmx.faces.length / 3).toBe(2998 + 418 + 304 + 304);
  expect(pmx.textures).toEqual(['tex0.png', 'tex1.png']);
  expect(pmx.materials.length).toBe(2);
  for (const material of pmx.materials) {
    expect(material.diffuse[3]).toBe(1);
  }
  const hornStart = pmx.materials[0].faceVertexCount;
  const hornEnd = hornStart + pmx.materials[1].faceVertexCount;
  const hornVertexIds = Array.from(new Set(pmx.faces.slice(hornStart, hornEnd))).sort((a, b) => a - b);
  expect(hornVertexIds.length).toBe(498);
  const firstHalf = hornVertexIds.slice(0, 249);
  const secondHalf = hornVertexIds.slice(249);
  let pmxSwapped = 0;
  const pmxBoneNames = new Set();
  for (let i = 0; i < 249; i++) {
    const a = pmx.vertices[firstHalf[i]];
    const b = pmx.vertices[secondHalf[i]];
    expect(Math.abs(a.pos[0] + b.pos[0])).toBeLessThan(1e-4);
    expect(Math.abs(a.pos[1] - b.pos[1]) + Math.abs(a.pos[2] - b.pos[2])).toBeLessThan(1e-4);
    const weighted = vertex => vertex.bones
      .map((bone, k) => ({ name: pmx.bones[bone], weight: vertex.weights[k] }))
      .filter(entry => entry.weight > 1e-4)
      .map(entry => [entry.name, Math.round(entry.weight * 1e4) / 1e4])
      .sort((x, y) => x[0].localeCompare(y[0]));
    const original = weighted(a);
    const mirrored = weighted(b);
    for (const [name] of original) if (name.startsWith('L_')) pmxBoneNames.add(name);
    for (const [name] of mirrored) if (name.startsWith('R_')) pmxBoneNames.add(name);
    const flipped = original
      .map(([name, weight]) => [flipBoneName(name), weight])
      .sort((x, y) => x[0].localeCompare(y[0]));
    if (JSON.stringify(flipped) === JSON.stringify(mirrored)) pmxSwapped++;
  }
  expect(pmxSwapped).toBe(249);
  expect(Array.from(pmxBoneNames)).toEqual(
    expect.arrayContaining(['L_hairSMid', 'L_hairSRoot', 'R_hairSMid', 'R_hairSRoot'])
  );

  expect(pageErrors).toEqual([]);
});
