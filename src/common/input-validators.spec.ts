import { escapeLikePattern } from './input-validators';

describe('escapeLikePattern', () => {
  it('leaves ordinary text alone', () => {
    expect(escapeLikePattern('lunch at Super U')).toBe('lunch at Super U');
  });

  it('escapes % and _ so they match literally', () => {
    expect(escapeLikePattern('50%_off')).toBe('50\\%\\_off');
  });

  it('escapes backslashes first', () => {
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b');
  });
});
