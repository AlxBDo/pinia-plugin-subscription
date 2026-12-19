import type { TraceEvent } from '../types/trace'

export default class TraceGroupState {
    private readonly groups = new Map<string, string[]>()
    private readonly actions = new Map<string, Set<string>>()
    private readonly debugGroups = new Map<string, Set<string>>()

    current(key?: string): string | undefined {
        const stack = key ? this.groups.get(key) : undefined
        return stack?.[stack.length - 1]
    }

    start({ groupId, scope }: Pick<TraceEvent, 'groupId' | 'scope'>, instanceId?: string): void {
        if (!groupId || !scope) { return }
        const key = instanceId ?? scope
        const stack = this.groups.get(key) ?? []
        if (!stack.includes(groupId)) { stack.push(groupId) }
        this.groups.set(key, stack)
    }

    end({ groupId, scope }: Pick<TraceEvent, 'groupId' | 'scope'>, instanceId?: string): void {
        if (!groupId || !scope) { return }
        const key = instanceId ?? scope
        const stack = this.groups.get(key)
        if (!stack) { return }
        const index = stack.lastIndexOf(groupId)
        if (index >= 0) { stack.splice(index, 1) }
        if (!stack.length) { this.groups.delete(key) }
    }

    startDebugGroup(scope?: string, groupId?: string, instanceId?: string): void {
        const key = instanceId ?? scope
        if (key && groupId) { this.add(this.debugGroups, key, groupId) }
        this.start({ groupId, scope }, instanceId)
    }

    endDebugGroup(scope?: string, groupId?: string, instanceId?: string): void {
        const key = instanceId ?? scope
        if (key && groupId) { this.remove(this.debugGroups, key, groupId) }
        this.endLifecycleGroup(scope, groupId, instanceId)
    }

    endLifecycleGroup(scope?: string, groupId?: string, instanceId?: string): void {
        const key = instanceId ?? scope
        if (!key || !groupId || !this.actions.get(key)?.has(groupId)) {
            this.end({ groupId, scope }, instanceId)
        }
    }

    startAction(scope?: string, groupId?: string, instanceId?: string): void {
        const key = instanceId ?? scope
        if (!key || !groupId) { return }
        this.add(this.actions, key, groupId)
        this.start({ groupId, scope }, instanceId)
    }

    endAction(scope?: string, groupId?: string, instanceId?: string): void {
        const key = instanceId ?? scope
        if (!key || !groupId) { return }
        this.remove(this.actions, key, groupId)
        if (!this.debugGroups.get(key)?.has(groupId)) {
            this.end({ groupId, scope }, instanceId)
        }
    }

    clear(key?: string): void {
        if (key !== undefined) {
            this.groups.delete(key)
            this.actions.delete(key)
            this.debugGroups.delete(key)
            return
        }
        this.groups.clear()
        this.actions.clear()
        this.debugGroups.clear()
    }

    private add(map: Map<string, Set<string>>, key: string, groupId: string): void {
        const groups = map.get(key) ?? new Set<string>()
        groups.add(groupId)
        map.set(key, groups)
    }

    private remove(map: Map<string, Set<string>>, key: string, groupId: string): void {
        const groups = map.get(key)
        groups?.delete(groupId)
        if (!groups?.size) { map.delete(key) }
    }
}
