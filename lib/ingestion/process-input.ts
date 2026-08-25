import { ingestRecoveryCase } from "@/lib/normalization/normalize-recovery-case";
import { validateRecoveryInput, type RecoveryInputValidation } from "@/lib/schemas/recovery-case";

export async function processRecoveryInput(input: unknown): Promise<
  | { success: true; case: Awaited<ReturnType<typeof ingestRecoveryCase>>; validation: RecoveryInputValidation }
  | { success: false; validation: RecoveryInputValidation }
> {
  const validation = validateRecoveryInput(input);

  if (!validation.success) {
    return { success: false, validation };
  }

  const recoveryCase = await ingestRecoveryCase(validation.data);
  return { success: true, case: recoveryCase, validation };
}
