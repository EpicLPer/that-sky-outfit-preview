const { test, expect } = require('@playwright/test');

test('all seven mirrorX catalog items render both halves', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/index.html?lang=en');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);

  const mirrorItems = {
    hat: [
      'Horn AP12DoubleFeather 01',
      'Horn AP12DeluxeFeather 01',
      'Horn RainbowPoppy 02',
      'Horn PastryEars',
    ],
    horn: [
      'Horn AP06Tassel',
      'Horn AP27ManateeFins',
      'Horn BloomSunflowerEarring',
    ],
  };

  for (const [slot, titles] of Object.entries(mirrorItems)) {
    await page.locator(`.wiki-cat-btn[data-cat="${slot}"]`).click();
    for (const title of titles) {
      const item = page.locator(`.wiki-icon-btn[title="${title}"]`);
      await expect(item).toHaveCount(1);
      await item.click();
      await expect.poll(async () => page.evaluate(category => {
        const group = window.__outfitGroup;
        return group.children.filter(
          child => child.userData && child.userData.slotKey === category
        ).length;
      }, slot)).toBe(2);
      const mirrored = await page.evaluate(category => {
        const group = window.__outfitGroup;
        return group.children.some(
          child => child.userData
            && child.userData.slotKey === category
            && child.userData.mirrored
        );
      }, slot);
      expect(mirrored).toBe(true);
    }
  }

  expect(pageErrors).toEqual([]);
});

test('single-sided mirrorX items create a mirrored skinned part', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/index.html?lang=en');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);

  await page.locator('.wiki-cat-btn[data-cat="horn"]').click();
  const item = page.locator('.wiki-icon-btn[title="Horn AP06Tassel"]');
  await expect(item).toHaveCount(1);
  await item.click();

  await expect.poll(async () => page.evaluate(() => {
    const group = window.__outfitGroup;
    if (!group) return 0;
    return group.children.filter(
      child => child.userData && child.userData.slotKey === 'horn'
    ).length;
  })).toBe(2);

  const details = await page.evaluate(() => {
    const group = window.__outfitGroup;
    const parts = group.children
      .filter(child => child.userData && child.userData.slotKey === 'horn');
    const original = parts.find(child => !child.userData.mirrored);
    const mirrored = parts.find(child => child.userData.mirrored);
    const originalPositions = original.geometry.attributes.position.array;
    const mirroredPositions = mirrored.geometry.attributes.position.array;
    const originalBones = original.geometry.attributes.boneIndices.array;
    const mirroredBones = mirrored.geometry.attributes.boneIndices.array;
    let positionsMirrored = true;
    let boneIndicesDiffer = false;
    for (let i = 0; i < originalPositions.length; i += 3) {
      if (Math.abs(originalPositions[i] + mirroredPositions[i]) > 1e-5) {
        positionsMirrored = false;
        break;
      }
    }
    for (let i = 0; i < originalBones.length; i++) {
      if (originalBones[i] !== mirroredBones[i]) {
        boneIndicesDiffer = true;
        break;
      }
    }
    return {
      parts: parts.map(child => ({
        name: child.name,
        mirrored: !!child.userData.mirrored,
        hasBones: !!child.geometry.attributes.boneIndices,
        boneCount: child.geometry.attributes.boneIndices
          ? child.geometry.attributes.boneIndices.count : 0,
      })),
      positionsMirrored,
      boneIndicesDiffer,
    };
  });

  expect(details.parts.some(part => part.mirrored)).toBe(true);
  expect(details.parts.every(part => part.hasBones)).toBe(true);
  expect(details.parts.every(part => part.boneCount > 0)).toBe(true);
  expect(details.positionsMirrored).toBe(true);
  expect(details.boneIndicesDiffer).toBe(true);

  // Switching between two mirrored items must remove the old pair instead of
  // accumulating extra right-side meshes.
  await page.locator('.wiki-icon-btn[title="Horn AP27ManateeFins"]').click();
  await expect.poll(async () => page.evaluate(() => {
    const group = window.__outfitGroup;
    return group.children.filter(
      child => child.userData && child.userData.slotKey === 'horn'
    ).length;
  })).toBe(2);

  const wornRow = page.locator('.wiki-worn-item').filter({ hasText: 'Horn AP27ManateeFins' });
  await wornRow.locator('.wiki-worn-remove').click();
  await expect.poll(async () => page.evaluate(() => {
    const group = window.__outfitGroup;
    return group.children.filter(
      child => child.userData && child.userData.slotKey === 'horn'
    ).length;
  })).toBe(0);

  expect(pageErrors).toEqual([]);
});
