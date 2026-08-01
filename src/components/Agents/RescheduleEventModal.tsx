import { useState } from 'react';
import { X, Calendar, Clock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { invokeEdgeFunction } from '../../lib/invoke-edge-function';

interface CalendarEvent {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  status: string;
  location?: string | null;
  requestor_email?: string | null;
  requestor_name?: string | null;
  event_type?: string;
  property?: {
    address_line1: string;
    city: string;
    state: string;
  };
}

interface RescheduleEventModalProps {
  event: CalendarEvent;
  onClose: () => void;
  onRescheduled: () => void;
}

export function RescheduleEventModal({ event, onClose, onRescheduled }: RescheduleEventModalProps) {
  const [loading, setLoading] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newStartTime, setNewStartTime] = useState('');
  const [newEndTime, setNewEndTime] = useState('');

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const newStartDateTime = new Date(`${newDate}T${newStartTime}`);
      const newEndDateTime = new Date(`${newDate}T${newEndTime}`);

      if (newEndDateTime <= newStartDateTime) {
        alert('End time must be after start time');
        setLoading(false);
        return;
      }

      const { error: updateError } = await supabase
        .from('calendar_events')
        .update({
          original_start_time: event.start_time,
          original_end_time: event.end_time,
          start_time: newStartDateTime.toISOString(),
          end_time: newEndDateTime.toISOString(),
          status: 'pending',
          reschedule_status: 'pending_confirmation',
          reschedule_requested_at: new Date().toISOString(),
        })
        .eq('id', event.id);

      if (updateError) throw updateError;

      if (event.requestor_email) {
        try {
          await invokeEdgeFunction('send-viewing-reschedule', {
            calendarEventId: event.id,
          });
        } catch (notificationError) {
          await supabase
            .from('calendar_events')
            .update({
              original_start_time: null,
              original_end_time: null,
              start_time: event.start_time,
              end_time: event.end_time,
              status: event.status,
              reschedule_status: null,
              reschedule_requested_at: null,
            })
            .eq('id', event.id);
          throw notificationError;
        }
      }

      onRescheduled();
      onClose();
    } catch (error) {
      console.error('Error rescheduling event:', error);
      alert('Failed to reschedule event. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
        <div className="flex items-center justify-between p-6 border-b">
          <h2 className="text-xl font-bold text-gray-800">Reschedule {event.title}</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition"
          >
            <X size={24} />
          </button>
        </div>

        <form onSubmit={handleReschedule} className="p-6">
          <div className="mb-4 p-4 bg-gray-50 rounded-lg">
            <h3 className="font-semibold text-gray-800 mb-2">Current Details</h3>
            <p className="text-sm text-gray-600">
              {new Date(event.start_time).toLocaleString('en-US', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                <Calendar size={16} />
                New Date
              </label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                required
                min={new Date().toISOString().split('T')[0]}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                <Clock size={16} />
                New Start Time
              </label>
              <input
                type="time"
                value={newStartTime}
                onChange={(e) => setNewStartTime(e.target.value)}
                required
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                <Clock size={16} />
                New End Time
              </label>
              <input
                type="time"
                value={newEndTime}
                onChange={(e) => setNewEndTime(e.target.value)}
                required
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="flex gap-3 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition"
              disabled={loading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition disabled:opacity-50"
              disabled={loading}
            >
              {loading ? 'Rescheduling...' : 'Reschedule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
