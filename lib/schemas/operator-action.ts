import { z } from "zod";

import { OPERATOR_ACTIONS } from "@/lib/domain/enums";

export const operatorActionRequestSchema = z.object({
  requestedAction: z.enum(OPERATOR_ACTIONS),
  reason: z.string().trim().max(500).optional()
}).strict();

export type OperatorActionRequest = z.infer<typeof operatorActionRequestSchema>;
