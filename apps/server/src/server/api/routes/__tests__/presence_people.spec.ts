import { PersonRequest } from '../presence_people.js';

const dave = { name: 'Dave', devices: ['phone:dave'], office: 'dave_s_office' };
const parse = (fields: Record<string, unknown>) => PersonRequest.safeParse({ ...dave, ...fields });

describe('PersonRequest', () => {
  it('accepts a person with devices and an office', () => {
    expect(parse({}).success).toBe(true);
    expect(parse({ office: null, devices: [] }).success).toBe(true);
    expect(
      parse({ devices: ['iBeacon:12b3ca12-ad07-428c-a433-a47e716d124a-100-40004'] }).success,
    ).toBe(true);
  });

  it('trims the name and drops repeated devices', () => {
    expect(parse({ name: ' Dave ', devices: ['phone:dave', 'phone:dave'] }).data).toEqual(dave);
  });

  it('rejects a blank name, odd ids and extra fields', () => {
    expect(parse({ name: '  ' }).success).toBe(false);
    expect(parse({ devices: ['phone/dave'] }).success).toBe(false);
    expect(parse({ devices: ['a', 'b', 'c', 'd', 'e', 'f'] }).success).toBe(false);
    expect(parse({ office: '$where' }).success).toBe(false);
    expect(parse({ _id: '64b7f0c2a1b2c3d4e5f60718' }).success).toBe(false);
  });
});
