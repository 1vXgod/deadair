import { useEffect, useRef } from 'react';

/** Keys currently held (KeyboardEvent.code), kept in a ref so reading them never re-renders. */
export function usePressedKeys(enabled: boolean) {
  const keys = useRef(new Set<string>());

  useEffect(() => {
    const pressed = keys.current;
    if (!enabled) {
      pressed.clear();
      return;
    }
    const down = (event: KeyboardEvent) => {
      pressed.add(event.code);
      // Space would otherwise scroll or press a focused button.
      if (event.code === 'Space') event.preventDefault();
    };
    const up = (event: KeyboardEvent) => pressed.delete(event.code);
    const clear = () => pressed.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      pressed.clear();
    };
  }, [enabled]);

  return keys;
}

type WebGLSupport = 'none' | 'software' | 'hardware';
let support: WebGLSupport | undefined;

/** What draws the scene: a graphics card, the CPU (very slow), or nothing at all. */
export function webglSupport(): WebGLSupport {
  if (support) return support;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return (support = 'none');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    support = /swiftshader|llvmpipe|software|basic render/i.test(name) ? 'software' : 'hardware';
  } catch {
    support = 'none';
  }
  return support;
}
