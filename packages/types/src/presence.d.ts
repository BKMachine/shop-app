declare global {
  /** An ESPresense node: an ESP32 in one room that hears Bluetooth devices. */
  interface PresenceNode {
    /** The room id in its MQTT topics, e.g. dave_s_office. */
    id: string;
    /** The room name typed into the node, e.g. Dave's Office. */
    name: string;
    online: boolean;
    ip?: string;
    /** The node's own Wi-Fi signal, dBm. */
    wifiRssi?: number;
    version?: string;
    uptimeS?: number;
    /** When anything was last heard from it, ISO time. */
    lastSeen: string | null;
    /**
     * Its path-loss setting: distance = 10 ^ ((rssi@1m - rssi) / (10 * absorption)). ESPresense
     * defaults to 2.7. Unknown until the node publishes its settings.
     */
    absorption?: number;
  }

  /** One node's latest estimate of how far a device is. */
  interface PresenceReading {
    /** The node (room id) that heard it. */
    node: string;
    /** Metres, worked out by the node from signal strength. */
    distance: number;
    /** Received signal, dBm, with the node's rx_offset_rssi applied. */
    rssi: number;
    /** The signal the node expects from this device at 1 m, dBm: its calibration. */
    rssiAt1m?: number;
    /** When the node reported it, ISO time. */
    at: string;
  }

  /** A Bluetooth device that one or more nodes hear right now. */
  interface PresenceDevice {
    /** ESPresense's id: iBeacon:<uuid>-<major>-<minor>, irk:..., or a fingerprint like apple:1007:110. */
    id: string;
    /** A name the device or the node gave it, if any. */
    name?: string;
    /** Given an id or name in ESPresense's settings, so it is one of ours, not a passer-by. */
    known: boolean;
    /** Nearest first. */
    readings: PresenceReading[];
  }

  /** A presence-sensor radar (our own firmware, presence/<id>/...). */
  interface PresenceRadar {
    /** Device id, e.g. presence-fa3628. */
    id: string;
    /** The LOCATION set in its firmware. */
    location?: string;
    online: boolean;
    occupied: boolean;
    /** none, moving, still, both, or fallback when its radar UART is silent. */
    target?: string;
    /** Seconds it had been in its current occupied/vacant state when it last reported. */
    sinceS?: number;
    sensorOk?: boolean;
    lastSeen: string | null;
  }

  /** Someone the shop map looks for. Kept by the main server; admins edit it on the map. */
  interface PresencePerson {
    id: string;
    name: string;
    /** Their phones and tags, by ESPresense device id (e.g. phone:dave). */
    devices: string[];
    /** Their own office, by ESPresense room id (e.g. dave_s_office). */
    office: string | null;
  }

  /** Where a sensor sits on the shop floor plan, ft from the plan's top-left corner. */
  interface PresencePlacement {
    /** node:<room id> or radar:<device id>. */
    key: string;
    x: number;
    y: number;
  }

  /** Where a named device (someone's phone or tag) is, or was last heard. */
  interface PresenceWhereabouts {
    /** The id it was given in ESPresense, e.g. phone:dave. */
    id: string;
    name: string;
    /** Heard in the last 30 seconds. */
    here: boolean;
    /** The node (room id) it is nearest, or was when last heard. None if not heard since start. */
    node?: string;
    /** Metres from that node. */
    distance?: number;
    rssi?: number;
    /** When it was last heard there, ISO time. */
    at?: string;
  }

  interface PresenceSnapshot {
    nodes: PresenceNode[];
    radars: PresenceRadar[];
    devices: PresenceDevice[];
    /** Every named device, heard or not, by name. */
    whereabouts: PresenceWhereabouts[];
  }
}

export {};
