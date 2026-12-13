CREATE TABLE rooms (
  code TEXT PRIMARY KEY NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('chests', 'durak', 'old-maid', 'bluff')),
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 2 AND 6),
  status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'playing', 'finished')),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
  game_state TEXT
);

CREATE TABLE seats (
  id TEXT PRIMARY KEY NOT NULL,
  room_code TEXT NOT NULL REFERENCES rooms(code),
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  session_hash TEXT NOT NULL,
  UNIQUE (room_code, id),
  UNIQUE (room_code, position),
  UNIQUE (room_code, session_hash)
);

CREATE TABLE commands (
  room_code TEXT NOT NULL,
  seat_id TEXT NOT NULL,
  command_id TEXT NOT NULL,
  result TEXT NOT NULL,
  PRIMARY KEY (room_code, seat_id, command_id),
  FOREIGN KEY (room_code, seat_id) REFERENCES seats(room_code, id)
);

PRAGMA user_version = 1;
