import { describe, it, expect, beforeEach } from "vitest";
import { stringAsciiCV, uintCV } from "@stacks/transactions";

const ERR_UNAUTHORIZED = 1000;
const ERR_USER_EXISTS = 1001;
const ERR_INVALID_PRINCIPAL = 1002;
const ERR_INVALID_ROLE = 1003;
const ERR_INVALID_USERNAME = 1004;
const ERR_INVALID_EMAIL = 1005;
const ERR_INVALID_JOINED_TIMESTAMP = 1006;
const ERR_AUTHORITY_NOT_VERIFIED = 1007;
const ERR_MAX_USERS_EXCEEDED = 1008;
const ERR_INVALID_VERIFICATION_CODE = 1009;
const ERR_USER_NOT_FOUND = 1010;
const ERR_INVALID_UPDATE_PARAM = 1011;
const ERR_ROLE_NOT_VERIFIED = 1012;
const ERR_INVALID_LOCATION = 1013;
const ERR_INVALID_CURRENCY = 1014;
const ERR_INVALID_STATUS = 1015;
const ERR_INVALID_MAX_ROLES = 1016;
const ERR_UPDATE_NOT_ALLOWED = 1017;

interface User {
  id: number;
  username: string;
  role: string;
  verified: boolean;
  joined: number;
  email: string;
  location: string;
  currency: string;
  status: boolean;
  verificationCode: string;
}

interface UserUpdate {
  updateUsername: string;
  updateRole: string;
  updateEmail: string;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class UserRegistryMock {
  state: {
    nextUserId: number;
    maxUsers: number;
    registrationFee: number;
    authorityContract: string | null;
    admin: string;
    users: Map<string, User>;
    userUpdates: Map<string, UserUpdate>;
    usersByUsername: Map<string, string>;
  } = {
    nextUserId: 0,
    maxUsers: 5000,
    registrationFee: 500,
    authorityContract: null,
    admin: "ST1ADMIN",
    users: new Map(),
    userUpdates: new Map(),
    usersByUsername: new Map(),
  };

  blockHeight: number = 0;
  caller: string = "ST1TEST";

  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextUserId: 0,
      maxUsers: 5000,
      registrationFee: 500,
      authorityContract: null,
      admin: "ST1ADMIN",
      users: new Map(),
      userUpdates: new Map(),
      usersByUsername: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === this.caller) {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setRegistrationFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.registrationFee = newFee;
    return { ok: true, value: true };
  }

  registerUser(
    username: string,
    role: string,
    email: string,
    location: string,
    currency: string,
    verificationCode: string
  ): Result<number> {
    if (this.state.nextUserId >= this.state.maxUsers) return { ok: false, value: ERR_MAX_USERS_EXCEEDED };
    if (!username || username.length > 50) return { ok: false, value: ERR_INVALID_USERNAME };
    if (!["author", "verifier", "admin", "user"].includes(role)) return { ok: false, value: ERR_INVALID_ROLE };
    if (!email || email.length > 100) return { ok: false, value: ERR_INVALID_EMAIL };
    if (!location || location.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };
    if (!["STX", "USD", "BTC"].includes(currency)) return { ok: false, value: ERR_INVALID_CURRENCY };
    if (verificationCode.length !== 32) return { ok: false, value: ERR_INVALID_VERIFICATION_CODE };
    if (this.state.usersByUsername.has(username)) return { ok: false, value: ERR_USER_EXISTS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };
    this.stxTransfers.push({ amount: this.state.registrationFee, from: this.caller, to: this.state.authorityContract });
    const id = this.state.nextUserId;
    const user: User = {
      id,
      username,
      role,
      verified: false,
      joined: this.blockHeight,
      email,
      location,
      currency,
      status: true,
      verificationCode,
    };
    this.state.users.set(this.caller, user);
    this.state.usersByUsername.set(username, this.caller);
    this.state.nextUserId++;
    return { ok: true, value: id };
  }

  getUser(principal: string): User | null {
    return this.state.users.get(principal) || null;
  }

  verifyUser(target: string, code: string): Result<boolean> {
    const user = this.state.users.get(target);
    if (!user) return { ok: false, value: false };
    if (user.verificationCode !== code) return { ok: false, value: ERR_INVALID_VERIFICATION_CODE };
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.users.set(target, { ...user, verified: true, verificationCode: "" });
    return { ok: true, value: true };
  }

  updateUser(updateUsername: string, updateRole: string, updateEmail: string): Result<boolean> {
    const user = this.state.users.get(this.caller);
    if (!user) return { ok: false, value: false };
    if (!user.verified) return { ok: false, value: ERR_ROLE_NOT_VERIFIED };
    if (!updateUsername || updateUsername.length > 50) return { ok: false, value: ERR_INVALID_UPDATE_PARAM };
    if (!["author", "verifier", "admin", "user"].includes(updateRole)) return { ok: false, value: ERR_INVALID_ROLE };
    if (!updateEmail || updateEmail.length > 100) return { ok: false, value: ERR_INVALID_UPDATE_PARAM };
    if (this.state.usersByUsername.has(updateUsername) && this.state.usersByUsername.get(updateUsername) !== this.caller) {
      return { ok: false, value: ERR_USER_EXISTS };
    }
    const oldUsername = user.username;
    if (oldUsername !== updateUsername) {
      this.state.usersByUsername.delete(oldUsername);
      this.state.usersByUsername.set(updateUsername, this.caller);
    }
    const updated: User = {
      ...user,
      username: updateUsername,
      role: updateRole,
      email: updateEmail,
      joined: this.blockHeight,
    };
    this.state.users.set(this.caller, updated);
    this.state.userUpdates.set(this.caller, {
      updateUsername,
      updateRole,
      updateEmail,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  getUserCount(): Result<number> {
    return { ok: true, value: this.state.nextUserId };
  }

  checkUserExistence(username: string): Result<boolean> {
    return { ok: true, value: this.state.usersByUsername.has(username) };
  }

  deactivateUser(target: string): Result<boolean> {
    const user = this.state.users.get(target);
    if (!user) return { ok: false, value: false };
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.users.set(target, { ...user, status: false });
    return { ok: true, value: true };
  }
}

describe("UserRegistry", () => {
  let contract: UserRegistryMock;

  beforeEach(() => {
    contract = new UserRegistryMock();
    contract.reset();
  });

  it("registers a user successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const user = contract.getUser("ST1TEST");
    expect(user?.username).toBe("testuser");
    expect(user?.role).toBe("author");
    expect(user?.verified).toBe(false);
    expect(user?.email).toBe("test@example.com");
    expect(user?.location).toBe("Lagos");
    expect(user?.currency).toBe("STX");
    expect(user?.status).toBe(true);
    expect(user?.verificationCode).toBe("abcd1234abcd1234abcd1234abcd1234");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2AUTH" }]);
  });

  it("rejects duplicate usernames", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    const result = contract.registerUser(
      "testuser",
      "verifier",
      "test2@example.com",
      "Abuja",
      "USD",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_USER_EXISTS);
  });

  it("verifies a user successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    contract.caller = "ST1ADMIN";
    const result = contract.verifyUser("ST1TEST", "abcd1234abcd1234abcd1234abcd1234");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const user = contract.getUser("ST1TEST");
    expect(user?.verified).toBe(true);
    expect(user?.verificationCode).toBe("");
  });

  it("rejects verification with wrong code", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    contract.caller = "ST1ADMIN";
    const result = contract.verifyUser("ST1TEST", "wrongcode1234567890123456789012");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_VERIFICATION_CODE);
  });

  it("updates a user successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "olduser",
      "user",
      "old@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    contract.caller = "ST1ADMIN";
    contract.verifyUser("ST1TEST", "abcd1234abcd1234abcd1234abcd1234");
    contract.caller = "ST1TEST";
    const result = contract.updateUser("newuser", "verifier", "new@example.com");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const user = contract.getUser("ST1TEST");
    expect(user?.username).toBe("newuser");
    expect(user?.role).toBe("verifier");
    expect(user?.email).toBe("new@example.com");
    const update = contract.state.userUpdates.get("ST1TEST");
    expect(update?.updateUsername).toBe("newuser");
    expect(update?.updateRole).toBe("verifier");
    expect(update?.updateEmail).toBe("new@example.com");
  });

  it("rejects update for unverified user", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "user",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    const result = contract.updateUser("newuser", "verifier", "new@example.com");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ROLE_NOT_VERIFIED);
  });

  it("deactivates a user successfully", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    contract.caller = "ST1ADMIN";
    const result = contract.deactivateUser("ST1TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const user = contract.getUser("ST1TEST");
    expect(user?.status).toBe(false);
  });

  it("rejects deactivation by non-admin", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    const result = contract.deactivateUser("ST1TEST");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("returns correct user count", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "user1",
      "author",
      "u1@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    contract.caller = "ST2TEST";
    contract.registerUser(
      "user2",
      "verifier",
      "u2@example.com",
      "Abuja",
      "USD",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    const result = contract.getUserCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks user existence correctly", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.registerUser(
      "testuser",
      "author",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    let result = contract.checkUserExistence("testuser");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    result = contract.checkUserExistence("nonexistent");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(false);
  });

  it("rejects registration without authority contract", () => {
    const result = contract.registerUser(
      "noauth",
      "user",
      "noauth@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_VERIFIED);
  });

  it("rejects invalid username length", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.registerUser(
      "a".repeat(51),
      "user",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_USERNAME);
  });

  it("rejects invalid role", () => {
    contract.setAuthorityContract("ST2AUTH");
    const result = contract.registerUser(
      "invalidrole",
      "invalid",
      "test@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ROLE);
  });

  it("rejects max users exceeded", () => {
    contract.setAuthorityContract("ST2AUTH");
    contract.state.maxUsers = 1;
    contract.registerUser(
      "user1",
      "user",
      "u1@example.com",
      "Lagos",
      "STX",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    const result = contract.registerUser(
      "user2",
      "verifier",
      "u2@example.com",
      "Abuja",
      "USD",
      "abcd1234abcd1234abcd1234abcd1234"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_USERS_EXCEEDED);
  });

  it("parses user parameters with Clarity types", () => {
    const username = stringAsciiCV("testuser");
    const role = stringAsciiCV("author");
    const id = uintCV(0);
    expect(username.value).toBe("testuser");
    expect(role.value).toBe("author");
    expect(id.value).toEqual(BigInt(0));
  });
});