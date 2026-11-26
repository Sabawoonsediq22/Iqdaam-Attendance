# Task: Redesign and Implement Attendly Authentication System

## 1. Role and Responsibilities

Act as a Senior Software Engineer, Software Architect, UI/UX Engineer, and Next.js Specialist.

You are responsible for analyzing the existing application, understanding its architecture, and implementing a secure, maintainable, and user-friendly authentication system that follows modern software engineering and UI/UX best practices.

## 2. Main Objective

Completely replace the existing authentication workflow with a new passwordless, email-based OTP authentication system.

The application must support two user roles:

- Admin
- Teacher

Both roles must use the same authentication workflow, but their permissions and application access must be determined automatically based on their assigned roles.

## 3. Initial Administrator Setup

The first administrator must be created through an initial application setup process.

Requirements:

1. On application startup, check whether an administrator already exists in the database.
2. If no administrator exists, display an initial administrator setup screen.
3. Allow the first administrator to enter the required information, including their name and unique email address.
4. Verify ownership of the email through OTP before completing the initial administrator registration.
5. After successful verification, create the first administrator account and assign the admin role.
6. Once the first administrator has been successfully created, permanently disable the initial setup process.
7. Prevent unauthorized users from accessing or repeating the initial administrator registration.
8. Ensure that checking for and creating the first administrator is atomic to prevent concurrent initial registrations.

**Important:** Do not automatically seed an administrator account. The first administrator must be registered through the initial setup interface.

## 4. Additional Administrator Creation

After the initial administrator has been created:

1. Only existing authenticated administrators can create additional administrator accounts.
2. Administrators must use the Staff page to add another administrator.
3. The administrator must provide the new user's name and email address.
4. The email address must be unique across all user accounts.
5. Create the corresponding user account with the admin role and an appropriate pending verification status.
6. The newly created administrator must use the common login page to authenticate through email OTP.

Do not allow public administrator registration.

## 5. Teacher Account Creation

Teachers must automatically receive application access when they are created through the Staff page.

Requirements:

1. When an administrator creates a teacher, automatically create the corresponding authentication user account.
2. Automatically assign the teacher role.
3. Associate the authentication user with the corresponding teacher/staff record.
4. Use the teacher's email address as their unique identity.
5. Do not require administrators to create a separate authentication account for teachers.
6. Do not introduce a separate teacher registration workflow.
7. Teachers must authenticate using the same email OTP workflow as administrators.
8. If a teacher enters an email that is not associated with an eligible staff account, they must not receive access to the application.

## 6. Authentication Workflow

Implement a unified authentication experience for administrators and teachers.

### Step 1: Email Entry

- Display one common login page for all staff members.
- Allow users to enter their registered email address.
- Validate the email format.
- Check the account's eligibility on the server.
- If eligible, initiate OTP delivery.
- Do not reveal whether an email address belongs to a registered account through public login responses.

### Step 2: OTP Verification

- Send a six-digit verification code to the registered email address.
- Display a dedicated OTP verification interface.
- Allow users to enter and paste the complete OTP.
- Provide resend functionality with a countdown.
- Allow users to change their email address.
- Display appropriate loading, success, and error states.

### Step 3: Authentication and Redirection

After successful OTP verification:

- Create a secure authenticated session.
- Retrieve the user's role and account status from trusted server-side data.
- Redirect administrators to the admin dashboard.
- Redirect teachers to their appropriate teacher dashboard.
- Enforce role-based permissions on the server, not only through frontend navigation.

## 7. Security Requirements

Follow authentication and application security best practices.

- OTP expiration (5 minutes).
- OTP must be single-use.
- Store OTPs securely using hashing.
- Implement resend cooldowns.
- Limit OTP verification attempts.
- Implement rate limiting against repeated authentication requests.
- Prevent email enumeration.
- Normalize email addresses and enforce database-level uniqueness.
- Use secure session management and appropriate cookie settings.
- Validate authorization on protected server-side operations.
- Prevent users from accessing resources outside their assigned permissions.
- Revoke or invalidate sessions when appropriate, such as when an account is disabled.
- Never expose sensitive authentication information to the client.

## 8. Role-Based Access Control

### Admin

Administrators must have access according to the existing application permissions, including:

- Dashboard
- Staff management
- Student management
- Attendance management
- Examination management
- Payments and reports
- Other authorized administrative modules

### Teacher

Teachers must have access only to the functionality and data permitted by their teacher role.

In particular:

- Teachers must only access their assigned classes.
- Teachers must only manage attendance for their assigned classes.
- Teachers must not access administrative functionality.
- Teachers must not be able to modify their own roles or permissions.

Preserve the existing business rules and permissions wherever applicable.

## 9. UI/UX Requirements

Design the authentication experience according to modern, minimal, and user-friendly UI/UX principles.

- Use one shared login page for administrators and teachers.
- Use a clean email-entry screen.
- Use a dedicated OTP verification screen.
- Provide clear validation and error messages.
- Include loading and disabled states for asynchronous operations.
- Make OTP entry keyboard-friendly and support pasting six digits.
- Provide a resend countdown and change-email option.
- Ensure responsive layouts for desktop and mobile.
- Follow accessibility best practices.
- Reuse the application's existing design system, typography, colors, spacing, buttons, inputs, dialogs, and component patterns.

Avoid unnecessary screens, complicated interactions, visual clutter, and duplicated UI components.

## 10. Database and Architecture

Before implementing the changes:

- Analyze the existing database schema and authentication architecture.
- Understand the relationships between users, staff members, teachers, and roles.
- Determine whether the existing database structure needs modification.
- Implement appropriate migrations without losing existing application data.
- Maintain clear relationships between staff records and authentication users.
- Prevent duplicate accounts and orphaned records.
- Keep authentication logic modular, reusable, and maintainable.
- Follow the existing Next.js architecture and established coding conventions.

Do not introduce unnecessary dependencies or duplicate existing functionality.

## 11. Constraints

- Completely replace the existing authentication workflow rather than simply adding another authentication system alongside it.
- Do not automatically seed the first administrator.
- Do not allow public administrator or teacher registration.
- Do not require users to select their roles during login.
- Do not create separate login pages for different roles.
- Do not break existing application functionality, business logic, or database relationships.
- Do not make unrelated UI/UX changes.
- Do not bypass existing authorization requirements.

## 12. Testing and Acceptance Criteria

Verify the complete workflow, including:

1. First-time application startup with no administrator.
2. Successful initial administrator registration.
3. Prevention of repeated initial administrator registration.
4. Creation of additional administrators by existing administrators.
5. Automatic teacher user creation through the Staff page.
6. Prevention of duplicate email addresses.
7. Successful OTP delivery and verification.
8. Expired, incorrect, reused, and rate-limited OTP scenarios.
9. Authentication of both administrators and teachers through the same login page.
10. Correct role-based dashboard redirection.
11. Prevention of unauthorized access to protected routes and server operations.
12. Disabled account and session revocation behavior.
13. Responsive and accessible login and OTP interfaces.
14. Preservation of existing application functionality.

Run the relevant tests, type checks, linting, and build verification.

## 13. Final Deliverables

After implementation, provide:

- A summary of the existing authentication architecture.
- An explanation of the new authentication architecture.
- Database schema and migration changes.
- A description of the implemented authentication workflows.
- Security measures implemented.
- UI/UX changes.
- Tests performed and their results.
- Any remaining issues or recommendations.

**Important instruction:** First analyze the existing application and its architecture before making changes. Make implementation decisions based on the actual codebase rather than assumptions. Preserve existing functionality and prioritize security, maintainability, consistency, and user experience.