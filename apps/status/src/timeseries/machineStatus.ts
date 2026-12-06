import { Point } from '@influxdata/influxdb-client';
import machines from '../machines/index.js';

export async function storeMachineStatus(write: (points: Point[]) => Promise<void>): Promise<void> {
  const timestamp = new Date();
  const points: Point[] = [];
  for (const [id, machine] of machines) {
    const { name, department } = machine.toJSON();

    const point = new Point('status')
      .tag('dev', process.env.NODE_ENV !== 'production' ? 'dev' : 'prod')
      .timestamp(timestamp)
      .tag('name', name)
      .tag('id', id)
      .tag('department', department.trim() || 'Unassigned')
      .stringField('state', machine.getStatus());
    points.push(point);
  }

  if (points.length) await write(points);
}
