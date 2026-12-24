import { expect, it, vi } from 'vitest';

const put = vi.hoisted(() => vi.fn(async (_ns: string, _key: string, _value: unknown) => {}));
vi.mock('./data', () => ({ getData: async () => undefined, putData: put }));

import { updateProfile } from './profile';

it('mudanças feitas ao mesmo tempo não se sobrescrevem', async () => {
  await Promise.all([
    updateProfile({ name: 'Ana' }),
    updateProfile((now) => ({ avatar: { ...now.avatar, piece: 'queen' } })),
    updateProfile((now) => ({ avatar: { ...now.avatar, color: 'purple' } })),
    updateProfile({ placedLevel: 1 }),
  ]);
  expect(put.mock.lastCall?.[2]).toMatchObject({ name: 'Ana', avatar: { piece: 'queen', color: 'purple' }, placedLevel: 1 });
});
