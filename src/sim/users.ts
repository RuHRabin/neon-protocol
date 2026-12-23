/**
 * Users and groups of a NeonOS machine (like /etc/passwd and /etc/group).
 */
export interface User {
  uid: number;
  name: string;
  gid: number;
  home: string;
  shell: string;
  fullName?: string;
}

export interface Group {
  gid: number;
  name: string;
  members: string[];
}

export class UserDb {
  private users = new Map<number, User>();
  private groups = new Map<number, Group>();

  constructor(users: User[] = [], groups: Group[] = []) {
    this.addUser({ uid: 0, name: 'root', gid: 0, home: '/root', shell: '/bin/bash' });
    this.addGroup({ gid: 0, name: 'root', members: [] });
    for (const g of groups) this.addGroup(g);
    for (const u of users) this.addUser(u);
  }

  addUser(u: User): void {
    this.users.set(u.uid, u);
  }

  addGroup(g: Group): void {
    this.groups.set(g.gid, g);
  }

  user(uid: number): User | undefined {
    return this.users.get(uid);
  }

  userByName(name: string): User | undefined {
    for (const u of this.users.values()) if (u.name === name) return u;
    return undefined;
  }

  groupByName(name: string): Group | undefined {
    for (const g of this.groups.values()) if (g.name === name) return g;
    return undefined;
  }

  group(gid: number): Group | undefined {
    return this.groups.get(gid);
  }

  /** Name for display (ls -l); falls back to the number, as Linux does. */
  userName(uid: number): string {
    return this.users.get(uid)?.name ?? String(uid);
  }

  groupName(gid: number): string {
    return this.groups.get(gid)?.name ?? String(gid);
  }

  /** Primary group plus supplementary groups. */
  groupsOf(uid: number): number[] {
    const u = this.users.get(uid);
    if (!u) return [];
    const out = new Set<number>([u.gid]);
    for (const g of this.groups.values()) if (g.members.includes(u.name)) out.add(g.gid);
    return [...out];
  }

  allUsers(): User[] {
    return [...this.users.values()].sort((a, b) => a.uid - b.uid);
  }
}
