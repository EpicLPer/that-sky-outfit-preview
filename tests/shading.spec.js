const { test, expect } = require('@playwright/test');

async function shadingModes(page) {
  return page.evaluate(() => {
    const modes = new Set();
    window.__outfitGroup.traverse(object => {
      if (object.material && object.material.uniforms
        && object.material.uniforms.uShadingMode) {
        modes.add(object.material.uniforms.uShadingMode.value);
      }
    });
    return Array.from(modes);
  });
}

test('shading mode switches shader uniforms, compiles cleanly and persists', async ({ page }) => {
  const pageErrors = [];
  const shaderErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (
      message.type() === 'error'
      && /shader|WebGLProgram|GLSL|uniform/i.test(message.text())
    ) {
      shaderErrors.push(message.text());
    }
  });

  await page.goto('/index.html?lang=en&shading=project');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);
  await expect(page.locator('#shadingSelect')).toHaveValue('project');
  await expect.poll(async () => page.evaluate(() => {
    const group = window.__outfitGroup;
    let found = false;
    group && group.traverse(object => {
      if (object.material && object.material.uniforms
        && object.material.uniforms.uShadingMode) found = true;
    });
    return found;
  })).toBe(true);
  await expect.poll(() => shadingModes(page)).toContain(0);

  await page.selectOption('#shadingSelect', 'ingame');
  await expect(page.locator('#shadingSelect')).toHaveValue('ingame');
  await expect.poll(() => shadingModes(page)).toContain(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sky-wardrobe-shading'))).toBe('ingame');
  await expect.poll(() => page.evaluate(() => new URL(location.href).searchParams.get('shading'))).toBe('ingame');

  await page.reload();
  await expect(page.locator('#shadingSelect')).toHaveValue('ingame');
  await expect.poll(() => page.locator('.wiki-icon-btn').count()).toBeGreaterThan(0);
  await expect.poll(() => shadingModes(page)).toContain(1);

  await page.selectOption('#shadingSelect', 'project');
  await expect.poll(() => shadingModes(page)).toContain(0);
  await expect.poll(() => page.evaluate(() => new URL(location.href).searchParams.get('shading'))).toBe('project');

  await page.selectOption('#langSelect', 'de');
  await expect(page.locator('#shadingSelect option[value="project"]')).toHaveText('Projekt');
  await expect(page.locator('#shadingSelect option[value="ingame"]')).toHaveText('Im Spiel');

  expect(pageErrors).toEqual([]);
  expect(shaderErrors).toEqual([]);
});
