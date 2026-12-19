/// <reference types="jest" />

import { defaultDepartmentColor } from '../department_service.js';

describe('defaultDepartmentColor', () => {
  it('seeds the known departments with the colours the chart used', () => {
    expect(defaultDepartmentColor('3 Axis')).toBe('#257de0');
    expect(defaultDepartmentColor(' DTs ')).toBe('#f47230');
    expect(defaultDepartmentColor('Swiss')).toBe('#ee7fac');
  });

  it('gives another department the same spare colour every time', () => {
    const first = defaultDepartmentColor('Grinding');
    expect(first).toMatch(/^#[0-9a-f]{6}$/);
    expect(defaultDepartmentColor('grinding')).toBe(first);
  });
});
