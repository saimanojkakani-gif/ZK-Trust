const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{3,32}$/;

/**
 * Validates login request body (identifier = email or username, non-empty password).
 */
export function validateLoginInput(req, res, next) {
  const { email, username, password } = req.body || {};
  const identifier = typeof email === 'string' ? email.trim() : typeof username === 'string' ? username.trim() : '';

  if (!identifier || identifier.length > 255) {
    return res.status(400).json({
      code: 'INVALID_INPUT',
      error: 'A valid email address or username is required.',
    });
  }

  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    return res.status(400).json({
      code: 'INVALID_INPUT',
      error: 'Password is required (max 128 characters).',
    });
  }

  return next();
}

/**
 * Validates self-registration input and strictly prevents self-assigning ADMIN role.
 */
export function validateRegisterInput(req, res, next) {
  const { username, email, password, role = 'HOLDER' } = req.body || {};

  if (typeof username !== 'string' || !USERNAME_REGEX.test(username.trim())) {
    return res.status(400).json({
      code: 'INVALID_INPUT',
      error: 'Username must be 3–32 characters using letters, numbers, underscores, dots, or hyphens.',
    });
  }

  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim()) || email.trim().length > 254) {
    return res.status(400).json({
      code: 'INVALID_INPUT',
      error: 'A valid email address is required.',
    });
  }

  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({
      code: 'INVALID_INPUT',
      error: 'Password must be between 8 and 128 characters.',
    });
  }

  const normalizedRole = String(role || 'HOLDER').trim().toUpperCase();
  if (normalizedRole === 'ADMIN') {
    return res.status(403).json({
      code: 'FORBIDDEN_ROLE',
      error: 'Self-registration as ADMIN is not permitted.',
    });
  }

  if (!['HOLDER', 'ISSUER', 'VERIFIER'].includes(normalizedRole)) {
    return res.status(400).json({
      code: 'INVALID_ROLE',
      error: "Role must be one of 'HOLDER', 'ISSUER', or 'VERIFIER'.",
    });
  }

  req.body.username = username.trim();
  req.body.email = email.trim().toLowerCase();
  req.body.role = normalizedRole;
  return next();
}
