import { Hono } from 'hono';
import { snapshot } from '../../presence/index.js';

const presence = new Hono();

/** What the presence sensors report right now. Changes arrive over the socket as . */
presence.get('/', (c) => c.json(snapshot()));

export default presence;
