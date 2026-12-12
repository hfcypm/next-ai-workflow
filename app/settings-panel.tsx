'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Moon, Settings2, Sun } from 'lucide-react';
import { Button } from '../components/ui/button';

type Appearance = 'light' | 'dark';
type Skin = 'mono' | 'ocean' | 'forest' | 'violet' | 'rose';
type FontSize = 'small' | 'medium' | 'large';
type Preferences = { appearance: Appearance; skin: Skin; fontSize: FontSize };

const defaults: Preferences = { appearance: 'light', skin: 'mono', fontSize: 'medium' };
const skins: Array<{ id: Skin; name: string; note: string; color: string }> = [
  { id: 'mono', name: '黑白', note: '简洁中性', color: '#24262a' },
  { id: 'ocean', name: '海洋蓝', note: '清晰沉稳', color: '#315ee8' },
  { id: 'forest', name: '森林绿', note: '自然平和', color: '#167553' },
  { id: 'violet', name: '暮紫', note: '创意灵感', color: '#7050d4' },
  { id: 'rose', name: '玫瑰', note: '温暖明快', color: '#c43d69' },
];
const fontSizes: Array<{ id: FontSize; label: string; sample: string }> = [
  { id: 'small', label: '小', sample: 'A' },
  { id: 'medium', label: '标准', sample: 'A' },
  { id: 'large', label: '大', sample: 'A' },
];

function readPreferences(): Preferences {
  const root = document.documentElement;
  const appearance = root.dataset.theme === 'dark' ? 'dark' : 'light';
  const skin = skins.some((item) => item.id === root.dataset.skin) ? root.dataset.skin as Skin : defaults.skin;
  const fontSize = fontSizes.some((item) => item.id === root.dataset.fontSize) ? root.dataset.fontSize as FontSize : defaults.fontSize;
  return { appearance, skin, fontSize };
}

function applyPreferences(preferences: Preferences) {
  const root = document.documentElement;
  root.dataset.theme = preferences.appearance;
  root.classList.toggle('dark', preferences.appearance === 'dark');
  root.dataset.skin = preferences.skin;
  root.dataset.fontSize = preferences.fontSize;
  try {
    localStorage.setItem('flowforge-settings', JSON.stringify(preferences));
    localStorage.setItem('flowforge-theme', preferences.appearance);
  } catch { /* Preferences still apply for this session. */ }
}

export default function SettingsPanel() {
  const [open, setOpen] = useState(false);
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const closeButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => setPreferences(readPreferences()), []);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  function updatePreferences(patch: Partial<Preferences>) {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    applyPreferences(next);
  }

  return (
    <>
      <Button
        ref={trigger}
        variant="outline"
        size="sm"
        className="settings-trigger"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Settings2 aria-hidden="true" />
        <span>设置</span>
      </Button>
      {open && (
        <div className="settings-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <header className="settings-header">
              <div><div className="settings-kicker">PERSONALIZE</div><h2 id="settings-title">外观设置</h2><p>调整显示效果，只影响当前浏览器。</p></div>
              <button ref={closeButton} className="settings-close" onClick={() => setOpen(false)} aria-label="关闭设置">×</button>
            </header>

            <fieldset className="settings-section">
              <legend>黑白版切换</legend>
              <p>选择浅色（白）或深色（黑）外观</p>
              <div className="settings-mode-options" role="radiogroup" aria-label="黑白版切换">
                <button type="button" role="radio" aria-checked={preferences.appearance === 'light'} className={preferences.appearance === 'light' ? 'settings-mode selected' : 'settings-mode'} onClick={() => updatePreferences({ appearance: 'light' })}>
                  <Sun aria-hidden="true" /><span><b>浅色版</b><small>白色画布</small></span>{preferences.appearance === 'light' && <Check className="settings-check" aria-hidden="true" />}
                </button>
                <button type="button" role="radio" aria-checked={preferences.appearance === 'dark'} className={preferences.appearance === 'dark' ? 'settings-mode selected' : 'settings-mode'} onClick={() => updatePreferences({ appearance: 'dark' })}>
                  <Moon aria-hidden="true" /><span><b>深色版</b><small>黑色画布</small></span>{preferences.appearance === 'dark' && <Check className="settings-check" aria-hidden="true" />}
                </button>
              </div>
            </fieldset>

            <fieldset className="settings-section">
              <legend>皮肤</legend>
              <p>选择界面强调色，与浅色／深色版自由组合</p>
              <div className="settings-skins" role="radiogroup" aria-label="界面皮肤">
                {skins.map((skin) => <button key={skin.id} type="button" role="radio" aria-checked={preferences.skin === skin.id} className={preferences.skin === skin.id ? 'settings-skin selected' : 'settings-skin'} onClick={() => updatePreferences({ skin: skin.id })}>
                  <span className="skin-swatch" style={{ '--swatch': skin.color } as CSSProperties}>{preferences.skin === skin.id && <Check aria-hidden="true" />}</span>
                  <span className="skin-copy"><b>{skin.name}</b><small>{skin.note}</small></span>
                </button>)}
              </div>
            </fieldset>

            <fieldset className="settings-section font-settings">
              <legend>字体大小</legend>
              <p>调整工作区文字尺寸</p>
              <div className="settings-font-options" role="radiogroup" aria-label="字体大小">
                {fontSizes.map((size) => <button key={size.id} type="button" role="radio" aria-checked={preferences.fontSize === size.id} className={preferences.fontSize === size.id ? 'settings-font selected' : 'settings-font'} onClick={() => updatePreferences({ fontSize: size.id })}>
                  <span className={`font-sample ${size.id}`}>{size.sample}</span><span>{size.label}</span>{preferences.fontSize === size.id && <Check className="settings-check" aria-hidden="true" />}
                </button>)}
              </div>
            </fieldset>
            <footer className="settings-footer"><span>设置会自动保存</span><button className="continue-button" onClick={() => setOpen(false)}>完成</button></footer>
          </section>
        </div>
      )}
    </>
  );
}
