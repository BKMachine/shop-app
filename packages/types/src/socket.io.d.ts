declare global {
  interface ServerToClientEvents {
    refresh: () => void;
    change: (status: { id: string; changes: Changes }) => void;
    status: (status: { id: string; status: MachineStatus }) => void;
    'refresh-data': () => void;
    /** Everything the presence sensors know right now, sent at most once a second. */
    presence: (snapshot: PresenceSnapshot) => void;
  }

  type EmitterEventNames = keyof ServerToClientEvents;
}

export {};
