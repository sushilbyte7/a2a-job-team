#!/bin/sh
# One container, three processes: Scout (:10001), Scribe (:10002),
# Coordinator ($PORT, serves UI + API). If any process dies, the
# container exits so the platform restarts it clean.
set -e
cd "$(dirname "$0")"

python -m scout.server &
SCOUT_PID=$!
python -m scribe.server &
SCRIBE_PID=$!
python -m coordinator.server &
COORD_PID=$!

trap 'kill $SCOUT_PID $SCRIBE_PID $COORD_PID 2>/dev/null' INT TERM

# Wait for the first process to exit, then bring the rest down.
while kill -0 $SCOUT_PID 2>/dev/null && kill -0 $SCRIBE_PID 2>/dev/null && kill -0 $COORD_PID 2>/dev/null; do
  sleep 2
done
echo "A process exited — shutting down container." >&2
kill $SCOUT_PID $SCRIBE_PID $COORD_PID 2>/dev/null || true
wait || true
exit 1
