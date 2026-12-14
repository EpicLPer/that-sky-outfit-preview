/* ===== features.js — free lighting / category rail wheel scroll / export buttons ===== */
'use strict';

function tr(key, vars) {
  return window.SkyI18n ? SkyI18n.t(key, vars) : key;
}

/* ---------- 分类栏：滚轮横向滚动（解决“无法选择后方选项”） ---------- */
(function () {
  const bar = document.querySelector('.wiki-cat-bar');
  if (bar) {
    bar.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        bar.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }
})();

/* ================================================================
 * 自由光影调节
 * ================================================================ */
const LIGHT_DEFAULTS = {
  bg: '#4a6072',
  ambient: '#808c94', ambientInt: 0.6,
  key: '#fff2dc', keyInt: 1.5,
  az: 218.7, el: 51.3,
  fill: '#7ab3e6', fillInt: 0.5,
};
let LIGHT_CUSTOM = { ...LIGHT_DEFAULTS };

function hexToVec3(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
function lightDirFromAzEl(azDeg, elDeg) {
  const az = azDeg * Math.PI / 180, el = elDeg * Math.PI / 180;
  return new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el)
  ).normalize();
}

function applyCustomLight() {
  if (!scene) return;
  const L = LIGHT_CUSTOM;
  scene.background = new THREE.Color(L.bg);
  ambientLight.color.set(L.ambient);
  ambientLight.intensity = Number(L.ambientInt);
  const dir = lightDirFromAzEl(L.az, L.el);
  shadowLight.color.set(L.key);
  shadowLight.intensity = Number(L.keyInt);
  shadowLight.position.copy(dir).multiplyScalar(10);
  fillLight.color.set(L.fill);
  fillLight.intensity = Number(L.fillInt);
  const keyN = hexToVec3(L.key).multiplyScalar(Number(L.keyInt));
  const ambN = hexToVec3(L.ambient).multiplyScalar(Number(L.ambientInt));
  const fillN = hexToVec3(L.fill).multiplyScalar(Number(L.fillInt));
  if (outfitGroup) {
    outfitGroup.traverse(o => {
      if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uAmbient) {
        o.material.uniforms.uAmbient.value.copy(ambN);
        o.material.uniforms.uKey.value.copy(keyN);
        o.material.uniforms.uFill.value.copy(fillN);
        o.material.uniforms.uLightDir.value.copy(dir);
      }
    });
  }
}

/* 把当前场景光照状态同步进面板（预设切换后调用） */
function syncLightFromScene() {
  if (!scene) return;
  LIGHT_CUSTOM.bg = '#' + scene.background.getHexString();
  LIGHT_CUSTOM.ambient = '#' + ambientLight.color.getHexString();
  LIGHT_CUSTOM.ambientInt = ambientLight.intensity;
  LIGHT_CUSTOM.key = '#' + shadowLight.color.getHexString();
  LIGHT_CUSTOM.keyInt = shadowLight.intensity;
  LIGHT_CUSTOM.fill = '#' + fillLight.color.getHexString();
  LIGHT_CUSTOM.fillInt = fillLight.intensity;
  const d = shadowLight.position.clone().normalize();
  LIGHT_CUSTOM.az = (Math.atan2(d.x, d.z) * 180 / Math.PI + 360) % 360;
  LIGHT_CUSTOM.el = Math.asin(Math.max(-1, Math.min(1, d.y))) * 180 / Math.PI;
  updateLightPanel();
}

/* ---------- 构建光影面板 ---------- */
const LIGHT_ROWS = [
  { k: 'ambientInt', labelKey: 'lighting.ambientIntensity', type: 'range', min: 0, max: 2, step: 0.05 },
  { k: 'keyInt', labelKey: 'lighting.keyIntensity', type: 'range', min: 0, max: 5, step: 0.1 },
  { k: 'key', labelKey: 'lighting.keyColor', type: 'color' },
  { k: 'az', labelKey: 'lighting.keyAzimuth', type: 'range', min: 0, max: 360, step: 1, unit: '°' },
  { k: 'el', labelKey: 'lighting.keyElevation', type: 'range', min: 0, max: 90, step: 1, unit: '°' },
  { k: 'fillInt', labelKey: 'lighting.fillIntensity', type: 'range', min: 0, max: 3, step: 0.05 },
  { k: 'fill', labelKey: 'lighting.fillColor', type: 'color' },
  { k: 'ambient', labelKey: 'lighting.ambientColor', type: 'color' },
  { k: 'bg', labelKey: 'lighting.background', type: 'color' },
];
let lightPanelEl = null;

function buildLightPanel() {
  if (lightPanelEl || !document.body) return;
  const panel = document.createElement('div');
  panel.className = 'wiki-light-panel';
  panel.id = 'lightPanel';
  panel.hidden = true;
  let html = `<div class="wiki-light-head">${tr('lighting.title')}<button id="btnLightClose" class="wiki-light-close" title="${tr('lighting.close')}">×</button></div>`;
  for (const r of LIGHT_ROWS) {
    html += `<div class="wiki-light-row"><label>${tr(r.labelKey)}</label>`;
    if (r.type === 'range') {
      html += `<input type="range" data-k="${r.k}" min="${r.min}" max="${r.max}" step="${r.step}"><span class="wiki-light-val" data-v="${r.k}"></span>`;
    } else {
      html += `<input type="color" data-k="${r.k}"><span class="wiki-light-val" data-v="${r.k}"></span>`;
    }
    html += '</div>';
  }
  html += `<div class="wiki-light-actions">
    <button id="btnLightSync" class="wiki-light-btn">${tr('lighting.sync')}</button>
    <button id="btnLightReset" class="wiki-light-btn">${tr('lighting.reset')}</button>
  </div>`;
  panel.innerHTML = html;
  document.body.appendChild(panel);
  lightPanelEl = panel;

  panel.querySelectorAll('input[data-k]').forEach(inp => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      LIGHT_CUSTOM[k] = inp.type === 'range' ? Number(inp.value) : inp.value;
      applyCustomLight();
      updateLightPanel();
    });
  });
  panel.querySelector('#btnLightClose').addEventListener('click', () => { panel.hidden = true; });
  panel.querySelector('#btnLightReset').addEventListener('click', () => {
    LIGHT_CUSTOM = { ...LIGHT_DEFAULTS };
    applyCustomLight();
    updateLightPanel();
  });
  panel.querySelector('#btnLightSync').addEventListener('click', syncLightFromScene);
}

function updateLightPanel() {
  if (!lightPanelEl) return;
  lightPanelEl.querySelectorAll('input[data-k]').forEach(inp => {
    const k = inp.dataset.k;
    if (inp.type === 'range') inp.value = LIGHT_CUSTOM[k];
    else inp.value = LIGHT_CUSTOM[k];
    const valEl = lightPanelEl.querySelector(`[data-v="${k}"]`);
    if (valEl) {
      const v = LIGHT_CUSTOM[k];
      valEl.textContent = inp.type === 'color' ? String(v) : (Math.round(Number(v) * 100) / 100 + (inp.dataset.k === 'az' || inp.dataset.k === 'el' ? '°' : ''));
    }
  });
}

function rebuildLightPanel() {
  const wasOpen = !!(lightPanelEl && !lightPanelEl.hidden);
  if (lightPanelEl) {
    lightPanelEl.remove();
    lightPanelEl = null;
  }
  buildLightPanel();
  if (wasOpen && lightPanelEl) {
    lightPanelEl.hidden = false;
    updateLightPanel();
  }
}

function outfitDownloadName(name) {
  const safe = normalizeOutfitName(name)
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return safe ? `sky-outfit-${safe}.json` : 'sky-outfit.json';
}

/* ---------- 穿搭代码面板（导出 / 导入） ---------- */
function bindOutfitShare() {
  const panel = document.getElementById('outfitSharePanel');
  const textarea = document.getElementById('outfitShareText');
  const fileInput = document.getElementById('outfitShareFile');
  const nameInput = document.getElementById('outfitShareName');
  const exportFields = document.getElementById('outfitShareExportFields');
  const exportActions = document.getElementById('outfitShareExportActions');
  const importActions = document.getElementById('outfitShareImportActions');
  const btnOpen = document.getElementById('btnOutfitCode');
  const btnClose = document.getElementById('btnShareClose');
  const btnModeExport = document.getElementById('btnShareModeExport');
  const btnModeImport = document.getElementById('btnShareModeImport');
  const btnCopy = document.getElementById('btnShareCopy');
  const btnDownload = document.getElementById('btnShareDownload');
  const btnOpenFile = document.getElementById('btnShareOpenFile');
  const btnApply = document.getElementById('btnShareApply');
  if (!panel || !textarea || !fileInput || !btnApply) return;

  let mode = 'export';
  const syncExportCode = () => { textarea.value = buildOutfitCode(); };

  function setMode(nextMode) {
    mode = nextMode === 'import' ? 'import' : 'export';
    const exporting = mode === 'export';
    panel.hidden = false;
    if (exportFields) exportFields.hidden = !exporting;
    if (exportActions) exportActions.hidden = !exporting;
    if (importActions) importActions.hidden = exporting;
    if (btnModeExport) {
      btnModeExport.classList.toggle('is-active', exporting);
      btnModeExport.setAttribute('aria-selected', exporting ? 'true' : 'false');
    }
    if (btnModeImport) {
      btnModeImport.classList.toggle('is-active', !exporting);
      btnModeImport.setAttribute('aria-selected', exporting ? 'false' : 'true');
    }
    textarea.readOnly = exporting;
    fileInput.value = '';
    if (exporting) {
      if (nameInput) nameInput.value = W.outfitName || '';
      syncExportCode();
      textarea.focus();
      textarea.select();
    } else {
      textarea.value = '';
      textarea.focus();
    }
    if (btnOpen) btnOpen.setAttribute('aria-expanded', 'true');
  }

  function closePanel() {
    panel.hidden = true;
    if (btnOpen) btnOpen.setAttribute('aria-expanded', 'false');
  }

  if (btnOpen) {
    btnOpen.setAttribute('aria-expanded', 'false');
    btnOpen.addEventListener('click', () => {
      if (panel.hidden) setMode('export');
      else closePanel();
    });
  }
  if (btnClose) btnClose.addEventListener('click', closePanel);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') closePanel();
  });
  if (btnModeExport) btnModeExport.addEventListener('click', () => { if (mode !== 'export') setMode('export'); });
  if (btnModeImport) btnModeImport.addEventListener('click', () => { if (mode !== 'import') setMode('import'); });

  if (nameInput) {
    nameInput.addEventListener('input', () => {
      W.outfitName = normalizeOutfitName(nameInput.value);
      if (mode === 'export') syncExportCode();
    });
    nameInput.addEventListener('blur', () => {
      nameInput.value = normalizeOutfitName(nameInput.value);
    });
  }

  // 角色换装时同步更新导出文本框；导入模式不覆盖用户正在编辑/粘贴的内容。
  document.addEventListener('sky-outfit-changed', () => {
    if (panel.hidden || mode !== 'export') return;
    syncExportCode();
  });

  if (btnCopy) {
    btnCopy.addEventListener('click', async () => {
      const text = textarea.value.trim();
      if (!text) {
        toast(tr('share.error.empty'), true);
        return;
      }
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch (_) { /* fall back to execCommand below */ }
      if (!copied) {
        textarea.focus();
        textarea.select();
        try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
      }
      toast(tr(copied ? 'share.copied' : 'share.copyFailed'), !copied);
    });
  }

  if (btnDownload) {
    btnDownload.addEventListener('click', () => {
      const text = textarea.value.trim();
      let parsed;
      try {
        parsed = parseOutfitCode(text);
      } catch (error) {
        toast(error.message, true);
        return;
      }
      const blob = new Blob([text + '\n'], { type: 'application/json;charset=utf-8' });
      expDownload(blob, outfitDownloadName(parsed.name));
      toast(tr('share.downloaded'));
    });
  }

  if (btnOpenFile) {
    btnOpenFile.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });
  }
  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      textarea.value = String(reader.result || '');
      textarea.focus();
      toast(tr('share.fileLoaded'));
    };
    reader.onerror = () => toast(tr('share.fileReadFailed'), true);
    reader.readAsText(file);
  });

  btnApply.addEventListener('click', async () => {
    if (btnApply.disabled) return;
    btnApply.disabled = true;
    try {
      await importOutfitCode(textarea.value);
      closePanel();
      toast(tr('share.imported'));
    } catch (error) {
      toast(error && error.message ? error.message : tr('share.error.invalid'), true);
    } finally {
      btnApply.disabled = false;
    }
  });
}

/* ---------- 绑定入口 ---------- */
async function initFeatures() {
  if (window.SkyI18n) {
    try { await SkyI18n.ready; } catch (error) { console.error('[i18n]', error); }
  }
  buildLightPanel();
  bindOutfitShare();
  if (window.SkyI18n) SkyI18n.onChange(() => rebuildLightPanel());
  const btnLight = document.getElementById('btnLight');
  if (btnLight) {
    btnLight.addEventListener('click', () => {
      if (!lightPanelEl) buildLightPanel();
      lightPanelEl.hidden = !lightPanelEl.hidden;
      if (!lightPanelEl.hidden) updateLightPanel();
    });
  }
  const btnEnv = document.getElementById('btnEnv');
  if (btnEnv) {
    btnEnv.addEventListener('click', () => {
      // wardrobe.js 的 applyEnv 已执行完，这里把新预设值同步进自定义面板
      setTimeout(syncLightFromScene, 0);
    });
  }
  const btnObj = document.getElementById('btnExportObj');
  if (btnObj) btnObj.addEventListener('click', () => { btnObj.disabled = true; exportOBJ().finally(() => { btnObj.disabled = false; }); });
  const btnGlb = document.getElementById('btnExportGlb');
  if (btnGlb) btnGlb.addEventListener('click', () => { btnGlb.disabled = true; exportGLBSkinned().finally(() => { btnGlb.disabled = false; }); });
  const btnPmx = document.getElementById('btnExportPmx');
  if (btnPmx) btnPmx.addEventListener('click', () => { btnPmx.disabled = true; exportPMX().finally(() => { btnPmx.disabled = false; }); });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initFeatures);
} else {
  initFeatures();
}
