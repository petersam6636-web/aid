import test from "node:test";
import assert from "node:assert/strict";
import { formatQueueCustomers } from "./format-customers";

test("formatQueueCustomers sorts earliest joiners first and maps phone vs phoneless entries", () => {
  const result = formatQueueCustomers({
    people: [
      {
        id: "q2",
        user_id: null,
        name: "Walk-in Guest",
        project_id: "p1",
        service_id: "s1",
        userMode: "phoneless",
        served: false,
        created_at: "2026-12-27T10:30:00.000Z",
        called_at: null,
      },
      {
        id: "q1",
        user_id: "u1",
        name: "Ticket Name",
        project_id: "p1",
        service_id: "s1",
        userMode: "phone",
        served: false,
        created_at: "2026-12-27T10:00:00.000Z",
        called_at: "2026-12-27T10:15:00.000Z",
      },
    ],
    customers: [
      {
        user_id: "u1",
        user_name: "Ama Osei",
        photo: "https://res.cloudinary.com/demo/image/upload/ama.jpg",
        phone_number: "+233241234567",
      },
    ],
    services: [{ id: "s1", service_name: "Standard Haircut" }],
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].id, "q1");
  assert.equal(result[0].customerName, "Ama Osei");
  assert.equal(result[0].phoneNumber, "+233241234567");
  assert.equal(result[0].status, "called");
  assert.equal(result[0].serviceName, "Standard Haircut");

  assert.equal(result[1].id, "q2");
  assert.equal(result[1].customerName, "Walk-in Guest");
  assert.equal(result[1].photoUrl, null);
  assert.equal(result[1].phoneNumber, null);
  assert.equal(result[1].status, "waiting");
});

test("formatQueueCustomers falls back cleanly when role or service is missing", () => {
  const result = formatQueueCustomers({
    people: [
      {
        id: "q3",
        user_id: "u-missing",
        name: "Kojo",
        project_id: "p1",
        service_id: "s-missing",
        userMode: "phone",
        served: false,
        created_at: "2026-12-27T11:00:00.000Z",
        called_at: null,
      },
    ],
    customers: [],
    services: [],
  });

  assert.equal(result[0].customerName, "Kojo");
  assert.equal(result[0].serviceName, "Service");
  assert.equal(result[0].photoUrl, null);
  assert.equal(result[0].phoneNumber, null);
});
