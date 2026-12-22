/** Brightness of a blinking lamp, for `Lamp`'s `level`. */
export const blink = (time: number, hz = 2) => (Math.sin(time * hz * Math.PI * 2) > 0 ? 1 : 0.08);
