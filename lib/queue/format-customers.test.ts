import test from "node:test";
import assert from "node:assert/strict";
import { formatQueueCustomers, getQueuePositionStatus } from "./format-customers";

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
  assert.equal(result[0].customerName, "Ticket Name");
  assert.equal(
    result[0].photoUrl,
    "https://res.cloudinary.com/demo/image/upload/ama.jpg",
  );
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

test("formatQueueCustomers prefers service_queues.phone_number over role phone_number including walk-ins", () => {
  const result = formatQueueCustomers({
    people: [
      {
        id: "q4",
        user_id: "u1",
        name: "Ama",
        phone_number: "+233 50 999 8888",
        project_id: "p1",
        service_id: "s1",
        userMode: "phone",
        served: false,
        created_at: "2026-12-27T12:00:00.000Z",
        called_at: null,
      },
      {
        id: "q5",
        user_id: null,
        name: "Walk-in",
        phone_number: "+233 24 777 6666",
        project_id: "p1",
        service_id: "s1",
        userMode: "phoneless",
        served: false,
        created_at: "2026-12-27T12:05:00.000Z",
        called_at: null,
      },
    ],
    customers: [
      {
        user_id: "u1",
        user_name: "Ama Osei",
        photo: null,
        phone_number: "+233 20 000 0000",
      },
    ],
    services: [{ id: "s1", service_name: "Trim" }],
  });

  assert.equal(result[0].phoneNumber, "+233 50 999 8888");
  assert.equal(result[1].phoneNumber, "+233 24 777 6666");
});

test("formatQueueCustomers returns valid roles.photo even when userMode is phoneless and rejects unsafe URLs", () => {
  const result = formatQueueCustomers({
    people: [
      {
        id: "q6",
        user_id: "u2",
        name: "Yaa",
        project_id: "p1",
        service_id: "s1",
        userMode: "phoneless",
        served: false,
        created_at: "2026-12-27T12:10:00.000Z",
        called_at: null,
      },
      {
        id: "q7",
        user_id: "u3",
        name: "Kwesi",
        project_id: "p1",
        service_id: "s1",
        userMode: "phone",
        served: false,
        created_at: "2026-12-27T12:15:00.000Z",
        called_at: null,
      },
    ],
    customers: [
      {
        user_id: "u2",
        user_name: "Yaa Asantewaa",
        photo: "https://res.cloudinary.com/demo/image/upload/yaa.jpg",
        phone_number: null,
      },
      {
        user_id: "u3",
        user_name: "Kwesi",
        photo: "javascript:alert(1)",
        phone_number: null,
      },
    ],
    services: [{ id: "s1", service_name: "Consultation" }],
  });

  assert.equal(
    result[0].photoUrl,
    "https://res.cloudinary.com/demo/image/upload/yaa.jpg",
  );
  assert.equal(result[0].customerName, "Yaa");
  assert.equal(result[1].photoUrl, null);
});

test("formatQueueCustomers falls back to roles.user_name when service_queues.name is blank", () => {
  const result = formatQueueCustomers({
    people: [
      {
        id: "q8",
        user_id: "u4",
        name: "   ",
        project_id: "p1",
        service_id: "s1",
        userMode: "phone",
        served: false,
        created_at: "2026-12-27T12:20:00.000Z",
        called_at: null,
      },
    ],
    customers: [
      {
        user_id: "u4",
        user_name: "Profile Fallback Name",
        photo: null,
        phone_number: null,
      },
    ],
    services: [{ id: "s1", service_name: "Trim" }],
  });

  assert.equal(result[0].customerName, "Profile Fallback Name");
});

test("getQueuePositionStatus maps 1st, 2nd, 3rd and remaining positions", () => {
  assert.deepEqual(getQueuePositionStatus(0, "waiting"), {
    label: "Your turn",
    tone: "turn",
  });
  assert.deepEqual(getQueuePositionStatus(0, "called"), {
    label: "Your turn",
    tone: "turn",
  });
  assert.deepEqual(getQueuePositionStatus(1, "waiting"), {
    label: "Prepare",
    tone: "prepare",
  });
  assert.deepEqual(getQueuePositionStatus(2, "waiting"), {
    label: "Get ready",
    tone: "ready",
  });
  assert.deepEqual(getQueuePositionStatus(3, "called"), {
    label: "Called",
    tone: "called",
  });
  assert.deepEqual(getQueuePositionStatus(3, "waiting"), {
    label: "Waiting",
    tone: "waiting",
  });
});
