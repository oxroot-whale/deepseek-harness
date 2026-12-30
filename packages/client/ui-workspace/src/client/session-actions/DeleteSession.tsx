/** Permanent Session-deletion confirmation and its in-flight and failure states. */
import { useCallback, useState } from 'react'
import type { WorkspaceCommandError } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  SessionDeleteConfirmInjected, SessionDeleteConfirmProps, SessionDeleteRequest,
} from '../contract/slots.ts'
import browserCss from '../rows/WorkspaceBrowser.module.css'

/**
 * The `shell.overlay` entry: nothing while no deletion confirmation is pending,
 * otherwise one dialog per requested Session. Confirming permanently deletes
 * the Session and its descendants; cancelling leaves it untouched.
 * @param props - the request hook, its settlement, the deletion hop, and the locale seat.
 * @returns the open dialog, or null.
 */
export function SessionDeleteConfirmDialog({
  useDeleteRequest, settleSessionDelete, deleteSession, t,
}: SessionDeleteConfirmProps) {
  const request = useDeleteRequest(pending => pending)
  if (request === null) return null
  return (
    <DeleteConfirmForm
      key={request.sessionId}
      request={request}
      deleteSession={deleteSession}
      onSettle={settleSessionDelete}
      t={t}
    />
  )
}

/** One request's dialog: in-flight and error state die with it. */
function DeleteConfirmForm({ request, deleteSession, onSettle, t }: {
  request: SessionDeleteRequest
  deleteSession: SessionDeleteConfirmInjected['deleteSession']
  onSettle: () => void
  t: SessionDeleteConfirmProps['t']
}) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = useCallback((): void => {
    if (deleting) return
    onSettle()
  }, [deleting, onSettle])
  const confirm = useCallback((): void => {
    setDeleting(true)
    setError(null)
    deleteSession(request.sessionId).then(() => {
      setDeleting(false)
      onSettle()
    }).catch((reason: unknown) => {
      setDeleting(false)
      setError(deleteFailureMessage(reason, t))
    })
  }, [deleteSession, onSettle, request.sessionId, t])
  return (
    <Modal
      open
      onClose={close}
      closeLabel={t('close')}
      tone="warning"
      title={t('delete.session.title')}
      description={t('delete.session.desc', { title: request.displayTitle })}
      footer={(
        <>
          <Button variant="outline" disabled={deleting} onClick={close}>{t('cancel')}</Button>
          <Button
            variant="outline"
            className={browserCss.deleteAction}
            disabled={deleting}
            onClick={confirm}
          >
            {t('delete.session.action')}
          </Button>
        </>
      )}
    >
      {deleting && <div className={browserCss.deleteStatus} role="status">{t('delete.session.pending')}</div>}
      {error !== null && <div className={browserCss.renameError} role="alert">{error}</div>}
    </Modal>
  )
}

/** A refusal the viewer can act on, or the generic retry message for every other failure. */
function deleteFailureMessage(reason: unknown, t: SessionDeleteConfirmProps['t']): string {
  const rpcError = reason instanceof Error && 'rpcError' in reason
    ? (reason as WorkspaceCommandError).rpcError
    : undefined
  return t(rpcError?.code === 'workspace/session-delete-unsupported'
    ? 'delete.session.unsupported'
    : 'delete.session.failed')
}
