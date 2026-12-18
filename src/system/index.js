// Member 4. No meeting data is stored or exported by the base project.
export async function saveMeeting(_meeting) {
  throw new Error('Saving meetings is not implemented yet.')
}

export async function listMeetings() {
  throw new Error('Meeting history is not implemented yet.')
}

export async function deleteMeeting(_id) {
  throw new Error('Deleting meetings is not implemented yet.')
}

export function exportMeeting(_meeting) {
  throw new Error('PDF export is not implemented yet.')
}
