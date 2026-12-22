import type { MachineDoc } from '../database/lib/machine/machine_model.js';
import logger from '../logger.js';
import { appendCycleHistory } from './cycle_history.js';
import { countDerived, countReading, markUnread, rollDay } from './daily_parts.js';
import { machineEvents } from './events.js';

// Operators often leave a machine switched on but unused, and its source keeps reporting it.
const IDLE_OFFLINE_MS = 4 * 60 * 60 * 1000;

/**
 * Whether a machine has sat idle long enough to show as offline. The time is taken from the
 * machine's last state change, which is saved across restarts, so a restart doesn't reset it.
 */
function isIdleTooLong(status: MachineStatus, lastStateTs: string, now: number): boolean {
  return status === 'idle' && now - new Date(lastStateTs).valueOf() >= IDLE_OFFLINE_MS;
}

/**
 * New values for a machine's state. A finished cycle is given as its time, and is added to the
 * history of recent cycles rather than replacing it.
 */
export type StateChanges<S extends MachineState> = Partial<Omit<S, 'lastCycle'>> & {
  lastCycle?: number;
};

abstract class Machine<S extends MachineState> {
  readonly id: string;
  readonly doc: MachineDoc;
  /** The state as the source reports it, where `online` means the machine can be reached. */
  private state: S;
  private status: MachineStatus;
  /** Reachable but idle for too long, so clients are shown it as offline. */
  private idleOffline = false;
  /**
   * Whether a wait for the operator is timed from the status leaving yellow. A source that times
   * the wait itself turns this off.
   */
  protected readonly timesOperatorWait: boolean = true;
  /** Parts the counter has gone up by since the machine last finished a cycle. */
  private partsSinceCycle = 0;
  /**
   * Whether those parts can't be put with the next cycle to finish, as some were counted at once
   * after the machine was out of reach. A restart doesn't know what came before it either.
   */
  private partsSinceCycleUnsure = true;
  /**
   * Machine time a part, from the last cycle that finished with parts counted: its time over the
   * parts counted with it. A program can count once a cycle, or once for each part it ran from a
   * fixture or a bar pull, which a cycle counting more than one catches.
   */
  private msPerPart: number | undefined;

  constructor(doc: MachineDoc, initialState: S, seedState?: Partial<S>) {
    this.doc = doc;
    this.id = doc._id.toString();
    this.state = { ...initialState, ...seedState };
    this.status = this.currentStatus();
  }

  /** Works out the status from the state alone, as it is also called while constructing. */
  protected abstract deriveStatus(state: S): MachineStatus;

  /** The state as the source reported it, which is what the source compares new values with. */
  getState(): Readonly<S> {
    return this.state;
  }

  getStatus(): MachineStatus {
    return this.status;
  }

  toJSON(): MachineData {
    const { departmentId, departmentName } = getMachineDepartment(this.doc.department);

    return {
      id: this.id,
      name: this.doc.name,
      displayName: this.doc.displayName || this.doc.name,
      serialNumber: this.doc.serialNumber,
      brand: this.doc.brand,
      source: this.doc.source,
      model: this.doc.model,
      type: this.doc.type,
      paths: this.doc.paths,
      departmentId,
      department: departmentName,
      location: this.doc.location,
      state: { ...this.state, online: this.shownOnline(), idleOffline: this.idleOffline },
      status: this.status,
    };
  }

  /** Applies the changes, then brings the status up to date with them. */
  update(changes: StateChanges<S>): void {
    const previousStatus = this.status;
    const previousStateTs = this.state.lastStateTs;
    const wasShownOnline = this.shownOnline();
    const wasIdleOffline = this.idleOffline;
    const wasIdle = previousStatus === 'idle' || this.idleOffline;

    const { partsToday } = this.state;
    if (changes.online === false && partsToday) {
      this.setPartsToday(markUnread(partsToday, Date.now()));
    }
    if (changes.online === false) this.partsSinceCycleUnsure = true;
    if (changes.lastCycle !== undefined) this.finishCycle(changes.lastCycle);
    this.noteChanges(changes);

    const sent = this.apply(changes);
    // Going idle is a change of state, even when what caused it, such as an alarm clearing or a
    // mode change, isn't one the source times from.
    if (!wasIdle && changes.lastStateTs === undefined && this.deriveStatus(this.state) === 'idle') {
      Object.assign(sent, this.apply({ lastStateTs: new Date().toISOString() } as StateChanges<S>));
    }
    const status = this.currentStatus();
    // Clients are only told about reaching the machine when it changes what they show.
    const shownOnline = this.shownOnline();
    if (shownOnline === wasShownOnline) delete sent.online;
    else sent.online = shownOnline;
    if (this.idleOffline !== wasIdleOffline) sent.idleOffline = this.idleOffline;
    this.emitChanges(sent);

    if (status === previousStatus) return;
    this.status = status;
    machineEvents.emit('status', { id: this.id, status });

    // Going offline doesn't mean the operator finished, so it isn't a completed wait.
    if (this.timesOperatorWait && previousStatus === 'yellow' && status !== 'offline') {
      const waited = Date.now() - new Date(previousStateTs).valueOf();
      this.emitChanges(this.apply({ lastOperatorTime: waited } as StateChanges<S>));
    }
  }

  /** Takes a reading of the machine's own part counter. */
  readPartCounter(counter: number): void {
    if (!Number.isInteger(counter) || counter < 0) return;
    const before = this.state.partsToday;
    const after = countReading(before, counter, Date.now(), this.partMs(this.msPerPart));
    this.partsSinceCycle += after.count - (before?.day === after.day ? before.count : 0);
    this.setPartsToday(after);
  }

  /**
   * Puts the parts counted since the last cycle with the one that just finished. Each gap between
   * cycles holds one cycle's parts, whether the counter goes up before the cycle is reported or
   * after it, so the time a part holds steady while the machine runs a job.
   */
  private finishCycle(ms: number): void {
    if (ms > 0 && this.partsSinceCycle > 0 && !this.partsSinceCycleUnsure) {
      this.msPerPart = ms / this.partsSinceCycle;
    }
    this.partsSinceCycle = 0;
    this.partsSinceCycleUnsure = false;
    this.cycleFinished();
  }

  /**
   * The machine time to give each part the counter goes up by now. `fromCycle` is worked out from
   * the cycles; a source that times parts another way can give its own time, or none to leave the
   * parts untimed.
   */
  protected partMs(fromCycle: number | undefined): number | undefined {
    return fromCycle;
  }

  /** Lets a source see each change before it is applied, as the state it replaces is still there. */
  protected noteChanges(_changes: StateChanges<S>): void {}

  /** Called as the machine finishes a cycle, after its parts have been put with it. */
  protected cycleFinished(): void {}

  /** Counts a part worked out from the machine's runs, which took `ms`. It may be setup. */
  addDerivedPart(production: boolean, ms?: number): void {
    this.setPartsToday(countDerived(this.state.partsToday, production, Date.now(), ms));
  }

  /** Starts the part count over once the day has changed. */
  startNewDay(): void {
    const { partsToday } = this.state;
    if (partsToday) this.setPartsToday(rollDay(partsToday, Date.now()));
  }

  private setPartsToday(partsToday: PartsToday): void {
    if (partsToday === this.state.partsToday) return;
    this.emitChanges(this.apply({ partsToday } as StateChanges<S>));
  }

  /** Brings the status up to date with the time, as a machine can sit idle without any changes. */
  checkIdle(): void {
    this.update({});
  }

  private currentStatus(): MachineStatus {
    const status = this.deriveStatus(this.state);
    const idleOffline = isIdleTooLong(status, this.state.lastStateTs, Date.now());
    if (idleOffline && !this.idleOffline) {
      logger.info(`Machine '${this.doc.name}' has been idle for 4 hours, showing offline`);
    }
    this.idleOffline = idleOffline;
    return idleOffline ? 'offline' : status;
  }

  private shownOnline(): boolean {
    return this.state.online && !this.idleOffline;
  }

  /** Applies the changes to the state, returning them as they are sent to clients. */
  private apply(changes: StateChanges<S>): Changes {
    const { lastCycle, ...values } = changes;
    const sent: Changes = { ...values };
    let next = { ...this.state, ...values } as S;

    if (lastCycle !== undefined) {
      const history = appendCycleHistory(this.state.lastCycle, lastCycle);
      next = { ...next, lastCycle: history };
      sent.lastCycle = history;
    }

    this.state = next;
    // The running cycle time changes with every message and clients don't show it.
    delete sent.cycle;
    return sent;
  }

  private emitChanges(sent: Changes): void {
    if (Object.keys(sent).length === 0) return;
    machineEvents.emit('change', { id: this.id, changes: sent });
  }
}

function getMachineDepartment(value: MachineDoc['department']): {
  departmentId: string | null;
  departmentName: string;
} {
  if (!value) {
    return { departmentId: null, departmentName: '' };
  }

  if (typeof value === 'string') {
    return { departmentId: null, departmentName: value };
  }

  if ('name' in value && typeof value.name === 'string') {
    return { departmentId: value._id.toString(), departmentName: value.name.trim() };
  }

  return { departmentId: value.toString(), departmentName: '' };
}

export default Machine;
