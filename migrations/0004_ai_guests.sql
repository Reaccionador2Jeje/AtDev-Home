CREATE TABLE ai_guest_usage (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY(day,visitor)
);
