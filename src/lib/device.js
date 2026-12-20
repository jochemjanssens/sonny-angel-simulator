// Phones and tablets (a finger as the main pointer) play endless Tetris with
// the touch buttons; computers with the keyboard. Each has its own ranking.
export const isMobileDevice = () => !!window.matchMedia?.('(pointer: coarse)').matches
export const deviceOf = () => (isMobileDevice() ? 'mobile' : 'desktop')
