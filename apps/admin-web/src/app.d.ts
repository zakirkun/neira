import type { AdminAccessContext } from '@neira/contracts';

declare global {
  namespace App {
    interface Locals {
      access: AdminAccessContext | null;
      adminToken: string | null;
    }
  }
}

export {};
