import { v4 as uuidv4 } from 'uuid';

/**
 * A new id each time the server starts. Pages compare it with the one they loaded with and
 * reload when it changes, so a deploy reaches every open page.
 */
export const SERVER_VERSION = uuidv4();
