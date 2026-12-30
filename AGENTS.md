# AGENTS.md — Buzaid

## 1. Project Overview

**Application Name:** Buzaid

Buzaid is a modern business management and quick queue management platform that connects customers with nearby businesses.

The platform helps customers discover services, join queues, monitor waiting times, and receive services without unnecessary physical waiting.

It also helps business owners manage their businesses, customers, services, products, queues, and financial records.

Buzaid has three main account roles:

- `customer` — People looking for nearby businesses and services.
- `user` — Business owners who manage their businesses.
- `admin` — Platform administrator who manages the entire Buzaid platform.

The platform must support different business categories, including:

- Salons and barbershops.
- Hospitals and clinics.
- Restaurants.
- Repair shops.
- Beauty and wellness businesses.
- Other service-based businesses.

The application must be flexible enough to support different industries without being restricted to one business type.

---

## 2. Technology Stack

Use the following technologies:

- Next.js 16
- React
- TypeScript
- Next.js App Router
- Tailwind CSS
- Supabase (Authentication, PostgreSQL, Storage and Realtime)
- Lucide React for icons

### Development Rules

- Use TypeScript throughout the application.
- Use the Next.js App Router.
- Prefer Server Components when client-side interactivity is unnecessary.
- Use Client Components when state, effects, browser APIs or event handlers are required.
- Use Tailwind CSS for styling.
- Avoid unnecessary custom CSS files.
- Do not use Next.js API routes as the primary backend.
- Use Supabase for database operations and backend functionality.
- Keep components reusable and properly separated.
- Use clear, descriptive component and variable names.
- Define named TypeScript interfaces and types.
- Avoid unnecessary dependencies.
- Keep the application optimized for affordable Android devices and low-bandwidth internet connections.

---

## 3. Brand Identity and Colour System

Buzaid uses a professional **Deep Navy + Electric Blue + White** colour identity.

The design should communicate:

- Trust.
- Professionalism.
- Simplicity.
- Reliability.
- Modern technology.
- Business productivity.

### Primary Brand Colours

| Colour | Hex | Usage |
|---|---|---|
| Deep Navy | `#0B1220` | Dark backgrounds |
| Electric Blue | `#2563EB` | Primary brand colour |
| Clean White | `#F8FAFC` | Light backgrounds |
| Slate | `#1E293B` | Dark surfaces |
| Muted Slate | `#64748B` | Secondary text |
| Border | `#E2E8F0` | Light borders |

### Supporting Colours

| Colour | Hex | Usage |
|---|---|---|
| Success Green | `#16A34A` | Successful operations |
| Danger Red | `#DC2626` | Errors and expenses |
| Warning Amber | `#F59E0B` | Warnings and pending activities |
| Info Blue | `#2563EB` | Information |

Supporting colours should only be used where their meaning is appropriate.

---

## 4. Theme System

Buzaid must support both Light Mode and Dark Mode from the beginning.

Users should be able to switch between themes.

Theme selection must be consistent throughout the entire application.

### Light Mode

| Element | Colour |
|---|---|
| Main background | `#F8FAFC` |
| Card background | `#FFFFFF` |
| Primary text | `#0F172A` |
| Secondary text | `#64748B` |
| Borders | `#E2E8F0` |
| Sidebar | `#FFFFFF` |
| Primary buttons | `#2563EB` |
| Hover background | `#EFF6FF` |

### Dark Mode

| Element | Colour |
|---|---|
| Main background | `#0B1220` |
| Card background | `#111C2E` |
| Primary text | `#F8FAFC` |
| Secondary text | `#94A3B8` |
| Borders | `#253247` |
| Sidebar | `#080F1C` |
| Primary buttons | `#2563EB` |
| Hover background | `#172A46` |

### Theme Rules

- Never hardcode light-only colours into components.
- Never hardcode dark-only colours into components.
- Use Tailwind's dark mode support.
- Ensure buttons, inputs, dropdowns, dialogs, tables, cards and navigation work in both themes.
- Avoid low-contrast text.
- Avoid excessive shadows and gradients.
- Keep the interface clean and professional.
- Theme changes should not break component layouts.
- Use a consistent theme toggle throughout the application.
- Respect the user's saved theme preference.

---

## 5. Application Roles

Buzaid has three account roles.

### Customer

The default role for every newly registered account.

Customers can:

- Discover nearby businesses.
- Search for businesses and services.
- View business profiles.
- Browse available services and products.
- Join available queues.
- View their queue positions.
- Monitor waiting progress.
- Receive queue updates.
- View their previous queue activities.
- Manage their personal profiles.

### User (Business Owner)

Business owners use Buzaid to manage their businesses.

They can:

- Register and manage businesses.
- Update business information.
- Upload business logos and images.
- Add, edit and manage services.
- Add, edit and manage products.
- Manage customers.
- Create and manage queues.
- Open and close queues.
- Update queue positions and statuses.
- Serve customers.
- Skip or cancel queue entries.
- Track business activities.
- Manage business financial records.
- Track income and expenses.
- Track stock and inventory.
- View business reports.

A business owner must only access businesses and records they are authorized to manage.

### Admin (Platform Administrator)

The admin is responsible for the entire Buzaid platform.

Admin capabilities include:

- Manage customers.
- Manage business owners.
- Manage businesses.
- Manage services and products across the platform.
- Monitor platform activities.
- Manage subscriptions and payments.
- Manage categories.
- View platform analytics.
- Manage reports.
- Suspend or reactivate accounts where appropriate.
- Manage platform settings.

Admin privileges must never be granted through public registration.

---

## 6. Authentication and Roles Database

Supabase Authentication handles account registration and login.

The `public.roles` table contains:

- `id` — UUID primary key.
- `user_id` — UUID referencing `auth.users.id`.
- `role` — `customer`, `user` or `admin`.

### Registration Rules

Every newly registered account automatically receives the `customer` role.

This must work for:

- Google authentication.
- Email and password authentication.
- Other supported Supabase authentication providers.

Use a PostgreSQL trigger on `auth.users` to automatically insert the new user's ID into `public.roles`.

Default role:

`customer`

The application must never manually insert the initial role during registration.

### Role Security

- Customers cannot promote themselves.
- Business owners cannot promote themselves to admin.
- Only authorized administrators can manage platform roles.
- Protect business data using appropriate Supabase RLS policies.
- Never expose the Supabase service role key in frontend code.

---

## 7. Main Application Sections

### Customer Application

The customer interface focuses on:

- Discovering nearby businesses.
- Searching for services.
- Viewing business information.
- Joining queues.
- Monitoring waiting positions.
- Managing queue activities.
- Viewing account information.

The interface should be mobile-first because most customers will access Buzaid through mobile devices.

### Business Owner Dashboard

The business dashboard focuses on:

- Business overview.
- Queue management.
- Customer management.
- Products.
- Services.
- Inventory.
- Financial ledger.
- Transactions.
- Business reports.
- Business settings.

### Admin Dashboard

The admin dashboard focuses on:

- Platform overview.
- User management.
- Business management.
- Subscription management.
- Platform activity.
- Reports.
- Categories.
- Platform settings.

---

## 8. Queue Management

Queue management is one of Buzaid's primary features.

Business owners must be able to:

- Open a queue.
- Close a queue.
- Add customers where permitted.
- View waiting customers.
- Update queue statuses.
- Call the next customer.
- Mark customers as served.
- Skip customers.
- Cancel queue entries.

Customers must be able to:

- Join an available queue.
- View their position.
- Monitor queue progress.
- Receive updates when their turn approaches.
- Leave a queue where permitted.

Queue statuses should be clearly defined and consistently used.

Examples:

- `waiting`
- `called`
- `serving`
- `served`
- `skipped`
- `cancelled`

Queue operations should be reliable and prevent duplicate or conflicting queue positions.

---

## 9. Business Ledger and Inventory

Buzaid must provide business owners with tools to track daily business activities.

### Financial Ledger

Track:

- Income.
- Expenses.
- Transactions.
- Outstanding payments.
- Debts.
- Business financial history.
- Profit and loss.

### Inventory

Track:

- Products.
- Stock quantities.
- Stock purchases.
- Stock sales.
- Stock adjustments.
- Items added.
- Items removed.

Financial records must be accurate and traceable.

Never silently delete important financial transactions. Use appropriate reversal or adjustment records.

---

## 10. UI and UX Guidelines

Buzaid should have a modern SaaS interface.

### Design Principles

- Clean layouts.
- Consistent spacing.
- Rounded cards.
- Clear typography.
- Professional dashboards.
- Simple navigation.
- Responsive layouts.
- Accessible buttons and inputs.
- Useful empty states.
- Loading indicators.
- Error handling.
- Clear success feedback.

### Responsive Design

The application must work on:

- Mobile phones.
- Tablets.
- Laptops.
- Desktop computers.

Prioritize mobile usability for customers.

Business and admin dashboards should also provide excellent desktop experiences.

### Performance

- Avoid unnecessary animations.
- Avoid excessive client-side rendering.
- Optimize images.
- Avoid unnecessarily large dependencies.
- Minimize network requests.
- Use pagination for large datasets.
- Use Supabase Realtime only where needed.
- Design for unstable internet connections.

---

## 11. Code Organization

Keep the project organized and maintainable.

Suggested structure:

```text
src/
├── app/
│   ├── (auth)/
│   ├── customer/
│   ├── business/
│   ├── admin/
│   ├── layout.tsx
│   └── page.tsx
│
├── components/
│   ├── ui/
│   ├── shared/
│   ├── customer/
│   ├── business/
│   └── admin/
│
├── lib/
│   ├── supabase/
│   └── utils/
│
├── types/
│
└── hooks/
```

This structure can evolve as the application grows.

---

## 12. Important Development Rules

1. Always follow this AGENTS.md file as the main project guide.
2. Do not introduce unrelated colour schemes.
3. Always support both light and dark modes.
4. Use TypeScript.
5. Prefer reusable components.
6. Do not duplicate existing functionality.
7. Do not modify working features unnecessarily.
8. Use Supabase for backend operations.
9. Respect the three account roles.
10. Protect user and business data.
11. Do not introduce unnecessary database triggers.
12. Do not manually create roles during registration.
13. Ensure mobile responsiveness.
14. Keep performance in mind, especially on low-end devices.
15. Explain important database changes before replacing existing structures.

---

## 13. Brand Summary

**Name:** Buzaid

**Brand identity:** Deep Navy + Electric Blue + White.

**Theme support:** Light Mode and Dark Mode.

**Platform:** Business Management and Quick Queue Management.

**Account roles:** Customer, User, Admin.

**Primary goal:** Connect customers to nearby services while helping businesses manage queues, customers, products, services, inventory and financial records.

Buzaid should be simple for customers, powerful for business owners and manageable by platform administrators.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
