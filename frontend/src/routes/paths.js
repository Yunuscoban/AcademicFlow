export const roleLabels = { student: 'Öğrenci', advisor: 'Danışman' };

export function dashboardPath(role) {
  return role === 'advisor' ? '/dashboard/advisor' : '/dashboard/student';
}
