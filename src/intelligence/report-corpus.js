// Invented meeting excerpts and hand-labelled expectations.
// Task tuples are [segment ID, description, owner, deadline].
// Statement tuples are [segment ID, exact text]. All dates are local.
export const corpus = [
  {
    name: 'planning without punctuation',
    date: '2026-12-20', participants: [],
    lines: [
      'So we need to analyze competitors, identify the target audience and prepare a strategy',
      'Please share the research notes by Friday',
      'The market has three distinct customer groups',
    ],
    expected: {
      tasks: [
        [1, 'So we need to analyze competitors', null, null],
        [1, 'identify the target audience', null, null],
        [1, 'prepare a strategy', null, null],
        [2, 'Please share the research notes by Friday', null, '2026-12-25'],
      ],
      decisions: [], questions: [],
      reasons: [[1, 'no_owner'], [2, 'from_instruction']],
    },
  },
  {
    name: 'named promises and uncertain dates',
    date: '2026-12-20', participants: ['Riya', 'Dev'],
    lines: [
      'Riya will send the draft by Friday.',
      'Dev will review the budget maybe by Monday.',
      'We also agreed to use the smaller venue.',
      'Share the final notes with Riya.',
    ],
    expected: {
      tasks: [
        [1, 'Riya will send the draft by Friday.', 'Riya', '2026-12-25'],
        [2, 'Dev will review the budget maybe by Monday.', 'Dev', null],
        [4, 'Share the final notes with Riya.', null, null],
      ],
      decisions: [[3, 'We also agreed to use the smaller venue.']], questions: [],
      reasons: [[2, 'deadline_hedged'], [4, 'no_owner']],
    },
  },
  {
    name: 'conditional and negative language',
    date: '2026-12-20', participants: ['Riya'],
    lines: [
      'Riya will book the room if funding arrives.',
      'Maybe Riya can send the notes.',
      'We will not hire another designer.',
      'If approved, Riya will submit the proposal.',
      'Update on the project.',
      'Plan is ready.',
    ],
    expected: {
      tasks: [], decisions: [], questions: [],
      reasons: [[1, 'conditional_promise_dropped'], [4, 'conditional_promise_dropped']],
    },
  },
  {
    name: 'requests and open questions',
    date: '2026-12-20', participants: ['Riya', 'Dev'],
    lines: [
      'Riya, can you send the report?',
      'Who will book the venue?',
      'Dev will book the venue.',
      'When is the launch?',
      'Maybe Friday.',
      'Dev, could you maybe review the plan?',
    ],
    expected: {
      tasks: [
        [1, 'Riya, can you send the report?', 'Riya', null],
        [3, 'Dev will book the venue.', 'Dev', null],
      ],
      decisions: [], questions: [[4, 'When is the launch?']],
      reasons: [[1, 'request_not_accepted'], [6, 'request_not_accepted']],
    },
  },
  {
    name: 'split segment and group instruction',
    date: '2026-12-20', participants: [],
    lines: [
      'Someone has to handle the proposal',
      'We decided to review the draft on Saturday.',
      'Upload the files before Friday.',
      'And schedule a progress check.',
    ],
    expected: {
      tasks: [
        [1, 'Someone has to handle the proposal', null, null],
        [3, 'Upload the files before Friday.', null, '2026-12-25'],
        [4, 'And schedule a progress check.', null, null],
      ],
      decisions: [[2, 'We decided to review the draft on Saturday.']], questions: [],
      reasons: [[3, 'from_instruction']],
    },
  },
  {
    name: 'joined source evidence',
    date: '2026-12-20', participants: ['Dev'],
    lines: [
      'Dev will',
      'submit the proposal tomorrow.',
      'Where will we meet?',
      'In the conference room.',
      'Who owns the budget?',
    ],
    expected: {
      tasks: [[1, 'Dev will submit the proposal tomorrow.', 'Dev', '2026-12-21']],
      decisions: [], questions: [[5, 'Who owns the budget?']], reasons: [],
    },
  },
]
