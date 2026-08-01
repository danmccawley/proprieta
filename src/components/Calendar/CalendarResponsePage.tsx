import { useState } from 'react';
import { AlertCircle, CheckCircle, Clock, XCircle } from 'lucide-react';
import { useNavigate, useRouter } from '../Navigation/Router';

const responseCopy = {
  confirmed: {
    title: 'Schedule confirmed',
    body: 'The proposed time is confirmed and the calendar has been updated.',
    tone: 'green',
    Icon: CheckCircle,
  },
  declined: {
    title: 'Change declined',
    body: 'The original time was restored. Contact the organizer to choose another time.',
    tone: 'amber',
    Icon: XCircle,
  },
  expired: {
    title: 'This link has expired',
    body: 'Open Proprieta or contact the organizer for a new reschedule request.',
    tone: 'amber',
    Icon: Clock,
  },
  'already-handled': {
    title: 'Response already recorded',
    body: 'This reschedule request was already completed. No additional change was made.',
    tone: 'blue',
    Icon: CheckCircle,
  },
  invalid: {
    title: 'Invalid response link',
    body: 'This link is incomplete or could not be verified.',
    tone: 'red',
    Icon: AlertCircle,
  },
  'not-found': {
    title: 'Event not found',
    body: 'The calendar event is no longer available.',
    tone: 'red',
    Icon: AlertCircle,
  },
  error: {
    title: 'We could not record your response',
    body: 'No calendar change was made. Please try again or contact the organizer.',
    tone: 'red',
    Icon: AlertCircle,
  },
} as const;

type ResponseResult = keyof typeof responseCopy;

export function CalendarResponsePage() {
  const { currentRoute } = useRouter();
  const navigate = useNavigate();
  const params = currentRoute.params || {};
  const requestedAction = params.action === 'confirm' || params.action === 'decline'
    ? params.action
    : null;
  const [result, setResult] = useState<ResponseResult | null>(
    params.result && params.result in responseCopy
      ? params.result as ResponseResult
      : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const content = result ? responseCopy[result] : null;
  const toneClasses = {
    green: 'bg-green-100 text-green-700',
    amber: 'bg-amber-100 text-amber-700',
    blue: 'bg-blue-100 text-blue-700',
    red: 'bg-red-100 text-red-700',
  } as const;

  const submitResponse = async () => {
    if (!requestedAction) {
      setResult('invalid');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/respond-calendar-event`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: params.eventId,
            action: requestedAction,
            expiresAt: params.expiresAt,
            signature: params.signature,
          }),
        },
      );
      const body = await response.json();
      setResult(
        body.result && body.result in responseCopy
          ? body.result as ResponseResult
          : 'error',
      );
    } catch {
      setResult('error');
    } finally {
      setSubmitting(false);
    }
  };

  const display = content || {
    title: requestedAction === 'confirm'
      ? 'Confirm the proposed time?'
      : requestedAction === 'decline'
        ? 'Decline the proposed time?'
        : 'Invalid response link',
    body: requestedAction === 'confirm'
      ? 'This will confirm the rescheduled calendar event.'
      : requestedAction === 'decline'
        ? 'This will restore the event’s original time.'
        : 'This link is incomplete or could not be verified.',
    tone: requestedAction ? 'blue' : 'red',
    Icon: requestedAction === 'decline' ? XCircle : requestedAction ? Clock : AlertCircle,
  } as const;
  const { Icon } = display;

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-16">
      <section className="mx-auto max-w-lg rounded-xl bg-white p-8 text-center shadow-md">
        <div className={`mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full ${toneClasses[display.tone]}`}>
          <Icon size={34} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-bold text-gray-900">{display.title}</h1>
        <p className="mt-3 text-gray-600">{display.body}</p>
        {!content && requestedAction && (
          <button
            type="button"
            onClick={submitResponse}
            disabled={submitting}
            className="mt-8 rounded-md bg-blue-600 px-5 py-3 font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting
              ? 'Saving response…'
              : requestedAction === 'confirm'
                ? 'Confirm new time'
                : 'Decline change'}
          </button>
        )}
        {(content || !requestedAction) && (
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="mt-8 rounded-md bg-blue-600 px-5 py-3 font-medium text-white transition hover:bg-blue-700"
          >
            Open Proprieta
          </button>
        )}
      </section>
    </main>
  );
}
