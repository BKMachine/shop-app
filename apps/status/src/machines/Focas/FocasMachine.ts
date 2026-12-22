import type { MachineDoc } from '../../database/lib/machine/machine_model.js';
import Machine, { type StateChanges } from '../Machine.js';

/**
 * Robodrills whose robot program keeps one cycle running for a whole run of parts, writing each
 * part's time in seconds to a macro variable as it goes. The cycle timer can't time their parts: a
 * run stopped early leaves few parts over a long cycle.
 */
const MACRO_TIMED = new Set(['rd1', 'rd2', 'rd3', 'rd4']);

function initialState(): FocasState {
  return {
    online: false,
    mainProgram: '',
    mainComment: '',
    runningProgram: '',
    runningComment: '',
    mode: 'UNAVAILABLE',
    execution: 'UNAVAILABLE',
    alarms: {},
    rapid: 0,
    mode2: 'UNAVAILABLE',
    execution2: 'UNAVAILABLE',
    alarms2: {},
    rapid2: 0,
    cycle: 0,
    macro_timer: 0,
    lastCycle: [],
    lastOperatorTime: 0,
    lastStateTs: new Date().toISOString(),
  };
}

class FocasMachine extends Machine<FocasState> {
  private readonly macroTimed: boolean;
  /**
   * The macro timer has changed since the cycle timer last started over, so a robot program is
   * writing it. A steady run writes the same seconds part after part, so the value alone can't
   * tell; and a program without the robot leaves an old one there.
   */
  private macroLive = false;
  /** The last cycle to finish was a robot run, whose time over its parts means nothing. */
  private lastCycleRobotRun = false;

  constructor(doc: MachineDoc, seedState?: Partial<FocasState>) {
    super(doc, initialState(), seedState);
    this.macroTimed = MACRO_TIMED.has(doc.name.toLowerCase());
  }

  protected override noteChanges(changes: StateChanges<FocasState>): void {
    if (changes.macro_timer !== undefined && changes.macro_timer !== this.getState().macro_timer) {
      this.macroLive = true;
    }
  }

  protected override cycleFinished(): void {
    this.lastCycleRobotRun = this.macroLive;
    this.macroLive = false;
  }

  /**
   * On a robot run, each part's macro time. Before the macro has moved in a run, the part is left
   * untimed if the cycle before was a robot run too, as its time can't be shared out by part;
   * otherwise the program isn't using the robot and the cycle timer is right.
   */
  protected override partMs(fromCycle: number | undefined): number | undefined {
    if (!this.macroTimed) return fromCycle;
    if (this.macroLive) {
      const seconds = this.getState().macro_timer;
      return typeof seconds === 'number' && seconds > 0 ? seconds * 1000 : undefined;
    }
    return this.lastCycleRobotRun ? undefined : fromCycle;
  }

  protected deriveStatus(state: FocasState): MachineStatus {
    const hasAlarm = Object.keys({ ...state.alarms, ...state.alarms2 }).length > 0;
    if (!state.online) return 'offline';
    if (hasAlarm) return 'red';
    if (state.execution === 'ACTIVE' || state.execution2 === 'ACTIVE') return 'green';
    if (
      (state.mode === 'AUTOMATIC' && state.execution === 'READY') ||
      (state.mode2 === 'AUTOMATIC' && state.execution2 === 'READY')
    ) {
      return 'yellow';
    }
    return 'idle';
  }
}

export default FocasMachine;
