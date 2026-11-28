# AI Restrictions (Layer 3 — Deferred)

## Prohibited until separately approved

During the Layer 1 and Layer 2 programme:

- Do not implement AI Tutor.
- Do not implement AI Quiz Generator.
- Do not implement AI Homework Generator.
- Do not implement AI Lesson Planner.
- Do not implement AI Summaries or AI-powered learning analytics.
- Do not integrate LLM APIs or add LLM dependencies.
- Do not implement RAG.
- Do not create embeddings or vector databases.
- Do not introduce AI API keys.
- Do not add `ai/` controllers or an AI module with working features.
- Do not add operational AI services.

The future AI module does not exist as an operational service.

## Permitted: prepare the architecture (design for AI without building AI)

Keep clean interfaces and domain boundaries so that adding AI later does not require rebuilding.

### Five architectural decisions

1. **Stable IDs** — every school, user, class, assignment, quiz, live session and recording has a stable
   database identifier.
2. **Event-based integration** — publish meaningful domain events such as `AssignmentSubmitted`,
   `QuizCompleted`, `LiveSessionEnded` and `RecordingPublished`.
3. **Separate domain logic** — e.g. a classroom session must not directly depend on the internals of the
   assignment module.
4. **Preserve content metadata** — store file ownership, class relationships, timestamps and access
   permissions.
5. **API contracts** — future AI services communicate through defined interfaces, never by directly
   modifying unrelated database tables.

### Future integration points (do not implement the AI side)

| Existing component | Future AI connection |
|--------------------|----------------------|
| User management | AI permissions and usage limits |
| Class management | Class and subject context |
| Study materials | Document retrieval |
| Assignments | Future AI assignment assistance |
| Quizzes | Future AI quiz generation |
| Live recordings | Future transcripts and summaries |
| Whiteboard | Future visual content analysis |
| Notifications | Future AI-generated recommendations |
| Analytics | Future learning insights |

### Example: structured recording data

Store recordings in a structured manner so a future AI service can consume an authorized recording
reference (e.g. to produce a transcript) without rewriting the recording system:

```
Recording
  id
  classId
  liveSessionId
  storageKey
  duration
  status
  visibility
  createdAt
```
