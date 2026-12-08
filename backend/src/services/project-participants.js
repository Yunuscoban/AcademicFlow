async function lockProjectParticipants(User, { studentId, advisorId }, transaction, lock) {
  const ids = [...new Set([studentId, advisorId])].sort((left, right) => left - right);
  const users = new Map();
  for (const id of ids) {
    users.set(id, await User.findByPk(id, { attributes: ['id', 'fullName', 'role'], transaction, lock }));
  }
  return { student: users.get(studentId), advisor: users.get(advisorId) };
}

module.exports = { lockProjectParticipants };
