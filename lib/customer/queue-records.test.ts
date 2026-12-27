import test from "node:test";
import assert from "node:assert/strict";
import { computeQueuePositionsById } from "./queue-records";

test("computeQueuePositionsById assigns 1-based positions per project ignoring served and cancelled rows", () => {
  const positions = computeQueuePositionsById([
    {
      id: "b-early",
      project_id: "proj-b",
      created_at: "2026-12-27T10:00:00.000Z",
      served: false,
      cancelled: false,
    },
    {
      id: "a-served",
      project_id: "proj-a",
      created_at: "2026-12-27T09:00:00.000Z",
      served: true,
      cancelled: false,
    },
    {
      id: "a-second",
      project_id: "proj-a",
      created_at: "2026-12-27T10:15:00.000Z",
      served: false,
      cancelled: false,
    },
    {
      id: "a-cancelled",
      project_id: "proj-a",
      created_at: "2026-12-27T09:30:00.000Z",
      served: false,
      cancelled: true,
    },
    {
      id: "a-first",
      project_id: "proj-a",
      created_at: "2026-12-27T10:00:00.000Z",
      served: null,
      cancelled: null,
    },
    {
      id: "a-tie-z",
      project_id: "proj-a",
      created_at: "2026-12-27T10:15:00.000Z",
      served: false,
      cancelled: false,
    },
  ]);

  assert.equal(positions.get("a-first"), 1);
  assert.equal(positions.get("a-second"), 2);
  assert.equal(positions.get("a-tie-z"), 3);
  assert.equal(positions.get("b-early"), 1);
  assert.equal(positions.has("a-served"), false);
  assert.equal(positions.has("a-cancelled"), false);
});
