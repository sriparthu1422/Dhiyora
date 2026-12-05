# Layer 1 manual checks (S12-7)

Automated tests sign in through a test-only endpoint and never use Google. These checks cover what
they cannot: real Google sign-in and a quick look at each dashboard. The project owner runs them on
the development setup before the `dhiyora-lms-v1` tag and records the outcome in the
[release report](layer1-release-report.md).

**Before you start:**

- `pnpm db:up` and `pnpm dev` are running.
- `.env` has the real `GOOGLE_CLIENT_ID`, and `AUTH_TEST_MODE=false`.
- Use two Google accounts: one for the teacher and one for the student.
- Use a private browser window for the student.

| #   | Check                                                                                                                    | Expected                                                                                                         | Result |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ------ |
| M1  | Open http://localhost:3000 while signed out                                                                              | You are sent to the login page; the Google button shows                                                          | Pass   |
| M2  | **AUTH-01 (real Google):** sign in with the teacher's Google account                                                     | Google's popup opens and closes; you reach the teacher dashboard (or onboarding if this account has no role yet) | Pass   |
| M3  | Account menu (top right) shows the right name, email and picture                                                         | Matches the Google account                                                                                       | Pass   |
| M4  | **AUTH-02 (real Google):** in a private window, sign in with the student's Google account and join a class with its code | The student reaches the student dashboard after the teacher approves                                             | Pass   |
| M5  | **AUTH-05:** sign out as the student, then press Back in the browser                                                     | The login page comes back; no student data is shown                                                              | Pass   |
| M6  | Walk through every menu item of the teacher dashboard                                                                    | Every page loads; nothing looks broken                                                                           | Pass   |
| M7  | Walk through every menu item of the student dashboard                                                                    | Every page loads; nothing looks broken                                                                           | Pass   |
| M8  | As the platform administrator, walk through every admin menu item                                                        | Every page loads; nothing looks broken                                                                           | Pass   |
| M9  | On a phone (or the browser's phone view), open the teacher and student dashboards and the menu                           | Readable, nothing cut off, the menu opens                                                                        | Pass   |

Write **Pass** or **Fail** (and what you saw) in the last column, or tell Claude the results.

**Moved to Sprint 23 (owner decision S12-7):** checking the Google Cloud Storage driver against a
real bucket.
