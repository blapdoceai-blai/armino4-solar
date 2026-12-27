import { describe, expect, it } from 'vitest';
import { pastedImage, pictureProblem } from '../src/screenshot';

const clip = (files: File[], text = '') => ({ files: files as unknown as FileList, getData: () => text });
const png = new File(['x'], 'image.png', { type: 'image/png' });
const pdf = new File(['x'], 'a.pdf', { type: 'application/pdf' });

describe('Ask ARMINO4 screenshots', () => {
  it('takes a pasted picture', () => {
    expect(pastedImage(clip([pdf, png]))).toBe(png);
  });
  it('leaves normal text pastes alone, also when the copy carries a picture of the text (Excel, Word)', () => {
    expect(pastedImage(clip([], 'hello'))).toBeNull();
    expect(pastedImage(clip([png], 'A1\tB1'))).toBeNull();
    expect(pastedImage(null)).toBeNull();
  });
  it('explains why a file cannot be attached', () => {
    expect(pictureProblem(png)).toBeNull();
    expect(pictureProblem({ name: 'IMG_1.HEIC', type: '' })).toBeNull();
    expect(pictureProblem(pdf)).toMatch(/Only pictures/);
  });
});
