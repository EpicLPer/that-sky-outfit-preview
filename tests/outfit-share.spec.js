const fs = require('fs');
const { test, expect } = require('@playwright/test');

async function wear(page, category, title) {
  await page.locator(`.wiki-cat-btn[data-cat="${category}"]`).click();
  const item = page.locator(`.wiki-icon-btn[title="${title}"]`);
  await expect(item).toHaveCount(1);
  await item.click();
}

async function outfitState(page) {
  return page.evaluate(() => ({
    worn: Object.fromEntries(
      Object.entries(W.worn).map(([slot, item]) => [slot, item.name])
    ),
    name: W.outfitName,
  }));
}

test('export mode shows a live, named outfit code and supports copy, download and localized labels', async ({ page }) => {
  test.setTimeout(60000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/index.html?lang=en&shading=project');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);

  await wear(page, 'hair', 'Hair TightCurls');
  await wear(page, 'hat', 'Hair AP07StrawHat 01');
  await wear(page, 'horn', 'Horn TuneBand');
  await wear(page, 'wing', 'Wing ClassicOne TGCBlue');
  const expectedItems = {
    body: 'CharSkyKid_Body_ClassicShortPants',
    hair: 'CharSkyKid_Hair_TightCurls',
    hat: 'CharSkyKid_Hair_AP07StrawHat_01',
    horn: 'CharSkyKid_Horn_TuneBand',
    wing: 'CharSkyKid_Wing_ClassicOne_TGCBlue',
  };
  await expect.poll(async () => (await outfitState(page)).worn).toEqual(expectedItems);

  const outfitButton = page.locator('#stageTools #btnOutfitCode');
  await expect(outfitButton).toHaveText('Export/Import');
  await expect(page.locator('#btnShareOutfit')).toHaveCount(0);
  await expect(page.locator('#btnImportOutfit')).toHaveCount(0);
  await outfitButton.click();

  const panel = page.locator('#outfitSharePanel');
  const textarea = page.locator('#outfitShareText');
  const nameInput = page.locator('#outfitShareName');
  const exportTab = page.locator('#btnShareModeExport');
  const importTab = page.locator('#btnShareModeImport');
  await expect(panel).toBeVisible();
  await expect(exportTab).toHaveClass(/is-active/);
  await expect(exportTab).toHaveAttribute('aria-selected', 'true');
  await expect(importTab).toHaveAttribute('aria-selected', 'false');
  await expect(page.locator('#outfitShareImportActions')).toBeHidden();
  await expect(page.locator('#outfitShareExportActions')).toBeVisible();
  await expect(nameInput).toBeVisible();
  expect(await textarea.evaluate(el => el.readOnly)).toBe(true);

  await nameInput.fill('Evening Stroll');
  const buildDoc = (items, name = 'Evening Stroll') => {
    const doc = { format: 'sky-outfit', version: 1 };
    if (name) doc.name = name;
    doc.items = items;
    return doc;
  };
  await expect.poll(async () => JSON.parse(await textarea.inputValue())).toEqual(buildDoc(expectedItems));
  let doc = JSON.parse(await textarea.inputValue());
  expect(Object.keys(doc.items)).toEqual(['body', 'hair', 'hat', 'horn', 'wing']);
  let code = JSON.stringify(buildDoc(expectedItems), null, 2);
  await expect(textarea).toHaveValue(code);

  // Live updates while the character is customized: item click.
  await page.locator('.wiki-cat-btn[data-cat="body"]').click();
  await page.locator('.wiki-icon-btn[title="Body Ghost"]').click();
  expectedItems.body = 'CharSkyKid_Body_Ghost';
  await expect.poll(async () => (await outfitState(page)).worn).toEqual(expectedItems);
  await expect.poll(async () => JSON.parse(await textarea.inputValue())).toEqual(buildDoc(expectedItems));
  await expect(panel).toBeVisible();
  await page.waitForTimeout(400);

  // Live updates while the character is customized: removing a worn item.
  const hairRow = page.locator('.wiki-worn-item').filter({ hasText: 'Hair TightCurls' });
  await hairRow.locator('.wiki-worn-remove').click();
  delete expectedItems.hair;
  await expect.poll(async () => (await outfitState(page)).worn).toEqual(expectedItems);
  await expect.poll(async () => JSON.parse(await textarea.inputValue())).toEqual(buildDoc(expectedItems));
  await expect.poll(() => page.locator('.wiki-viewport-loading').evaluate(
    el => el.classList.contains('is-loading')
  )).toBe(false);
  code = JSON.stringify(buildDoc(expectedItems), null, 2);
  await expect(textarea).toHaveValue(code);
  doc = JSON.parse(code);
  expect(Object.keys(doc.items)).toEqual(['body', 'hat', 'horn', 'wing']);

  // Copy uses the async clipboard API when available.
  await page.evaluate(() => {
    window.__copiedText = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async text => { window.__copiedText = text; } },
    });
  });
  await page.click('#btnShareCopy');
  await expect.poll(() => page.evaluate(() => window.__copiedText)).toBe(code);
  await expect(page.locator('#skyToast')).toHaveText('Outfit code copied.');

  expect(await page.evaluate(() => outfitDownloadName(''))).toBe('sky-outfit.json');
  expect(await page.evaluate(() => outfitDownloadName('  '))).toBe('sky-outfit.json');
  expect(await page.evaluate(() => outfitDownloadName('...'))).toBe('sky-outfit.json');
  expect(await page.evaluate(() => outfitDownloadName('  A / B: C?  '))).toBe('sky-outfit-A-B-C.json');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#btnShareDownload'),
  ]);
  expect(download.suggestedFilename()).toBe('sky-outfit-Evening-Stroll.json');
  const downloaded = fs.readFileSync(await download.path(), 'utf8');
  expect(downloaded).toBe(code + '\n');
  expect(JSON.parse(downloaded)).toEqual(doc);
  await expect(page.locator('#skyToast')).toHaveText('Outfit file downloaded.');

  // The code is language-independent, while the panel labels are localized.
  await page.selectOption('#langSelect', 'de');
  await expect(panel.locator('.wiki-share-head')).toContainText('Outfit-Code');
  await expect(page.locator('#btnOutfitCode')).toHaveText('Export/Import');
  await expect(exportTab).toHaveText('Export');
  await expect(importTab).toHaveText('Import');
  await expect(nameInput).toHaveAttribute('placeholder', 'Outfit-Name (optional)');
  await expect(textarea).toHaveValue(code);

  await textarea.press('Escape');
  await expect(panel).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('import mode applies pasted or loaded codes with names and rejects invalid ones atomically', async ({ page }) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/index.html?lang=en&shading=project');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);

  await wear(page, 'hair', 'Hair TightCurls');
  await wear(page, 'hat', 'Hair AP07StrawHat 01');
  await wear(page, 'horn', 'Horn TuneBand');
  await wear(page, 'wing', 'Wing ClassicOne TGCBlue');
  const shared = {
    body: 'CharSkyKid_Body_ClassicShortPants',
    hair: 'CharSkyKid_Hair_TightCurls',
    hat: 'CharSkyKid_Hair_AP07StrawHat_01',
    horn: 'CharSkyKid_Horn_TuneBand',
    wing: 'CharSkyKid_Wing_ClassicOne_TGCBlue',
  };
  await expect.poll(async () => (await outfitState(page)).worn).toEqual(shared);
  await page.click('#btnOutfitCode');
  await page.locator('#outfitShareName').fill('Festival Look');
  const sharedCode = await page.locator('#outfitShareText').inputValue();
  expect(JSON.parse(sharedCode)).toEqual({
    format: 'sky-outfit',
    version: 1,
    name: 'Festival Look',
    items: shared,
  });
  await page.click('#btnShareClose');

  // Change the outfit so importing has a visible effect.
  await wear(page, 'hat', 'Horn AP12Dove 01');
  await wear(page, 'horn', 'Horn AP09Yeti 01');
  const changed = {
    worn: {
      body: 'CharSkyKid_Body_ClassicShortPants',
      hair: 'CharSkyKid_Hair_TightCurls',
      hat: 'CharSkyKid_Horn_AP12Dove_01',
      horn: 'CharSkyKid_Horn_AP09Yeti_01',
      wing: 'CharSkyKid_Wing_ClassicOne_TGCBlue',
    },
    name: 'Festival Look',
  };
  await expect.poll(() => outfitState(page)).toEqual(changed);

  const panel = page.locator('#outfitSharePanel');
  const textarea = page.locator('#outfitShareText');
  const nameInput = page.locator('#outfitShareName');
  const apply = page.locator('#btnShareApply');
  const toast = page.locator('#skyToast');
  await page.click('#btnOutfitCode');
  await page.click('#btnShareModeImport');
  await expect(panel).toBeVisible();
  await expect(page.locator('#btnShareModeImport')).toHaveClass(/is-active/);
  await expect(page.locator('#btnShareModeImport')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#outfitShareExportFields')).toBeHidden();
  await expect(page.locator('#outfitShareExportActions')).toBeHidden();
  await expect(page.locator('#outfitShareImportActions')).toBeVisible();
  expect(await textarea.evaluate(el => el.readOnly)).toBe(false);
  await expect(textarea).toHaveValue('');

  async function expectRejected(text, message) {
    await textarea.fill(text);
    await apply.click();
    await expect(toast).toHaveText(message);
    await expect(panel).toBeVisible();
    expect(await outfitState(page)).toEqual(changed);
  }

  await expectRejected('not an outfit', 'Not a valid Sky outfit code.');
  await expectRejected(
    JSON.stringify({ format: 'sky-outfit', version: 2, items: {} }),
    'Unsupported outfit code version (2).'
  );
  await expectRejected(
    JSON.stringify({ format: 'sky-outfit', version: 1, name: 123, items: {} }),
    'Not a valid Sky outfit code.'
  );
  await expectRejected(
    JSON.stringify({ format: 'sky-outfit', version: 1, items: { horn: 'CharSkyKid_Horn_DoesNotExist' } }),
    'Item not found for Headwear: CharSkyKid_Horn_DoesNotExist'
  );
  await expectRejected(
    JSON.stringify({ format: 'sky-outfit', version: 1, items: { prop: 'CharSkyKid_Prop_None' } }),
    'Unknown outfit slot in code: prop'
  );
  await expectRejected('', 'Paste an outfit code first.');

  // A character change while in import mode must not overwrite the draft text.
  await textarea.fill('my import draft');
  await page.locator('.wiki-cat-btn[data-cat="body"]').click();
  await page.locator('.wiki-icon-btn[title="Body Ghost"]').click();
  changed.worn.body = 'CharSkyKid_Body_Ghost';
  await expect.poll(() => outfitState(page)).toEqual(changed);
  await expect(textarea).toHaveValue('my import draft');
  await page.waitForTimeout(400);

  // Valid pasted code replaces the whole outfit; a missing body falls back to
  // the default body, unlisted wearable slots are unequipped, and no name clears it.
  await textarea.fill(JSON.stringify({
    format: 'sky-outfit',
    version: 1,
    items: { wing: 'CharSkyKid_Wing_ClassicOne_TGCBlue' },
  }, null, 2));
  await apply.click();
  await expect(panel).toBeHidden();
  await expect(toast).toHaveText('Outfit applied.');
  await expect.poll(() => outfitState(page)).toEqual({
    worn: {
      body: 'CharSkyKid_Body_ClassicShortPants',
      wing: 'CharSkyKid_Wing_ClassicOne_TGCBlue',
    },
    name: '',
  });
  await expect.poll(() => page.evaluate(() => (
    window.__outfitGroup.children
      .map(child => child.name)
      .filter(Boolean)
  ))).toEqual(['body', 'wing']);

  // Restore the named outfit from a file through the Import mode.
  await page.click('#btnOutfitCode');
  await expect(page.locator('#btnShareModeExport')).toHaveClass(/is-active/);
  await page.click('#btnShareModeImport');
  await expect(textarea).toHaveValue('');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('#btnShareOpenFile'),
  ]);
  await chooser.setFiles({
    name: 'sky-outfit.json',
    mimeType: 'application/json',
    buffer: Buffer.from(sharedCode + '\n', 'utf8'),
  });
  await expect.poll(async () => (await textarea.inputValue()).trim()).toBe(sharedCode);
  await expect(toast).toHaveText('File loaded. Click Apply to wear the outfit.');
  await apply.click();
  await expect(panel).toBeHidden();
  await expect(toast).toHaveText('Outfit applied.');
  await expect.poll(() => outfitState(page)).toEqual({ worn: shared, name: 'Festival Look' });
  await expect.poll(() => page.evaluate(() => {
    const meshes = window.__outfitGroup.children.filter(child => child.name);
    const counts = {};
    for (const mesh of meshes) counts[mesh.name] = (counts[mesh.name] || 0) + 1;
    return counts;
  })).toEqual({ body: 1, hair: 1, hat: 1, horn: 1, wing: 1 });

  // Round-trip: Export shows the imported name and identical code; the toolbar
  // button toggles the panel closed.
  await page.click('#btnOutfitCode');
  await expect(panel).toBeVisible();
  await expect(page.locator('#btnShareModeExport')).toHaveClass(/is-active/);
  await expect(nameInput).toHaveValue('Festival Look');
  await expect(textarea).toHaveValue(sharedCode);
  await page.click('#btnOutfitCode');
  await expect(panel).toBeHidden();

  expect(pageErrors).toEqual([]);
});
