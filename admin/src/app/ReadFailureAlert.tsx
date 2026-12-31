import { RotateCw } from "lucide-react";
import { t } from "../i18n";
import { Banner } from "../ui/Banner";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import type { ReadFailure } from "./actions";

/**
 * The alert of an open dialog whose read failed (admin-architecture 11.1): the failure's text,
 * and "Try again" only when the failure is transient.
 */
export function ReadFailureAlert({
  failure,
  onRetry,
  retrying,
}: {
  failure: ReadFailure;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Banner
      tone="danger"
      title={failure.text}
      actions={
        failure.retry ? (
          <Button
            variant="link"
            aria-busy={retrying || undefined}
            className="aria-busy:opacity-50"
            onClick={onRetry}
          >
            {t("common.tryAgain")}
            <Icon icon={RotateCw} name="rotate-cw" />
          </Button>
        ) : undefined
      }
    />
  );
}
