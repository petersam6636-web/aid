import type { QueueCustomerPreview } from "@/components/customer-dashboard/types";
import type { Role, Service, ServiceQueue } from "@/types";
import { getSafeProfileImageUrl } from "../profile/validation";

export type QueuePersonInput = Pick<
  ServiceQueue,
  | "id"
  | "user_id"
  | "name"
  | "project_id"
  | "service_id"
  | "userMode"
  | "served"
  | "created_at"
  | "called_at"
> & {
  phone_number?: string | null;
};

export type QueueCustomerRoleInput = Pick<
  Role,
  "user_id" | "user_name" | "photo" | "phone_number"
>;

export type QueueServiceInput = Pick<Service, "id" | "service_name">;

export function formatQueueCustomers({
  people,
  customers,
  services,
}: {
  people: QueuePersonInput[];
  customers: QueueCustomerRoleInput[];
  services: QueueServiceInput[];
}): QueueCustomerPreview[] {
  const customerById = new Map(
    customers.map((customer) => [customer.user_id, customer]),
  );
  const serviceById = new Map(
    services.map((service) => [service.id, service.service_name]),
  );

  return [...people]
    .sort(
      (left, right) =>
        new Date(left.created_at).getTime() -
        new Date(right.created_at).getTime(),
    )
    .map((person) => {
      const customer = person.user_id
        ? customerById.get(person.user_id)
        : undefined;
      const status: QueueCustomerPreview["status"] = person.called_at
        ? "called"
        : "waiting";
      const isPhoneless = person.userMode === "phoneless";

      return {
        id: person.id,
        userId: person.user_id,
        projectId: person.project_id,
        customerName: isPhoneless
          ? person.name || "Customer"
          : customer?.user_name?.trim() || person.name || "Customer",
        photoUrl: getSafeProfileImageUrl(customer?.photo),
        phoneNumber:
          person.phone_number?.trim() ||
          (isPhoneless ? null : customer?.phone_number?.trim() || null),
        userMode: person.userMode,
        serviceName: serviceById.get(person.service_id) ?? "Service",
        joinedAt: person.created_at,
        served: person.served,
        status,
      };
    });
}
