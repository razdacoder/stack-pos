-- Wrong PINs in a row, per person (spec 0009, *PIN login on the till*). A row is there from the first wrong one until a
-- right one, or until the person gets another PIN.

CREATE TABLE pin_attempts (
  user_id TEXT NOT NULL,
  failures INTEGER NOT NULL,
  locked_until TEXT,
  pin_hash TEXT NOT NULL,
  PRIMARY KEY (user_id)
) STRICT, WITHOUT ROWID;
