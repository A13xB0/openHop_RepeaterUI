import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PolicyEngineSettings from '@/components/configuration/PolicyEngineSettings.vue';
import { useSystemStore } from '@/stores/system';
import { setLocale } from '@/i18n';

const api = vi.hoisted(() => ({
  getPolicyDocument: vi.fn(),
  updatePolicyDocument: vi.fn(),
}));
vi.mock('@/utils/api', () => ({ ApiService: api, default: api }));
vi.mock('@/composables/useUnsavedChanges', () => ({
  useUnsavedChanges: () => ({
    showUnsavedModal: false,
    requestLeave: vi.fn(),
    handleDiscard: vi.fn(),
    handleSave: vi.fn(),
    handleCancel: vi.fn(),
  }),
}));

const RADIOS = [
  { id: 'omni', radio_type: 'sx1262', radio: { frequency: 869618000 } },
  { id: 'yagi', radio_type: 'sx1262', radio: { frequency: 869618000 } },
];

const C0FFEE_RULE = {
  id: 1,
  name: 'C0FFEE via Yagi',
  enabled: true,
  if: {
    all: [
      { field: 'rx_radio_id', op: 'equals', value: 'yagi' },
      { field: 'last_hop', op: 'starts_with', value: 'C0FFEE' },
    ],
  },
  then: { action: 'allow', tx_radios: ['omni'], note: 'kept' },
};

async function mountWith(rules: unknown[], radios: unknown[] = RADIOS) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useSystemStore().stats = { config: { radios } } as never;
  api.getPolicyDocument.mockResolvedValue({
    success: true,
    data: {
      policy_engine: { enabled: true, default_action: 'allow', rules, objects: {} },
      groups: { channel_hashes: [], pubkeys: [] },
    },
  });
  api.updatePolicyDocument.mockResolvedValue({ success: true, data: {} });
  const wrapper = mount(PolicyEngineSettings, {
    global: { plugins: [pinia], stubs: { UnsavedChangesModal: true, Spinner: true } },
  });
  await flushPromises();
  await button(wrapper, 'Edit Settings').trigger('click');
  return wrapper;
}

function button(wrapper: VueWrapper, text: string) {
  return wrapper.findAll('button').find((b) => b.text() === text)!;
}

async function savedRules(wrapper: VueWrapper) {
  await button(wrapper, 'Save Changes').trigger('click');
  await flushPromises();
  return api.updatePolicyDocument.mock.calls.at(-1)![0].policy_engine.rules;
}

describe('policy rules that choose radios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setLocale('en');
  });

  it('lists the radios a rule repeats on and keeps them, and other then keys, on save', async () => {
    const wrapper = await mountWith([C0FFEE_RULE]);
    expect(wrapper.get('[data-testid="rule-tx-radios"]').text()).toContain('omni');
    const [rule] = await savedRules(wrapper);
    expect(rule.then).toEqual({ action: 'allow', tx_radios: ['omni'], note: 'kept' });
    expect(rule.if.all).toEqual(C0FFEE_RULE.if.all);
  });

  it('picks radios with the Repeat on boxes, in the node order', async () => {
    const wrapper = await mountWith([C0FFEE_RULE]);
    await button(wrapper, 'Edit').trigger('click');
    const modal = wrapper.get('.modal-backdrop');
    expect(modal.get('[data-testid="repeat-on"]').text()).toContain('869.618 MHz');
    expect((modal.get('[data-testid="repeat-on-omni"]').element as HTMLInputElement).checked).toBe(
      true,
    );
    await modal.get('[data-testid="repeat-on-yagi"]').trigger('change');
    expect(modal.get('[data-testid="last-hop-hint"]').text()).toContain('256 repeaters');
    await button(wrapper, 'Save Rule').trigger('click');
    const [rule] = await savedRules(wrapper);
    expect(rule.then.tx_radios).toEqual(['omni', 'yagi']);
  });

  it('drops tx_radios when the rule drops, and hides Repeat on', async () => {
    const wrapper = await mountWith([C0FFEE_RULE]);
    await button(wrapper, 'Edit').trigger('click');
    const modal = wrapper.get('.modal-backdrop');
    const action = modal
      .findAll('select')
      .find((s) => s.findAll('option').some((o) => o.attributes('value') === 'drop'))!;
    await action.setValue('drop');
    expect(modal.find('[data-testid="repeat-on"]').exists()).toBe(false);
    await button(wrapper, 'Save Rule').trigger('click');
    const [rule] = await savedRules(wrapper);
    expect(rule.then).toEqual({ action: 'drop', note: 'kept' });
  });

  it('hides Repeat on for a one-radio node with no radios named', async () => {
    const wrapper = await mountWith([], []);
    await button(wrapper, 'Add Rule').trigger('click');
    const modal = wrapper.get('.modal-backdrop');
    const action = modal
      .findAll('select')
      .find((s) => s.findAll('option').some((o) => o.attributes('value') === 'drop'))!;
    await action.setValue('allow');
    expect(modal.find('[data-testid="repeat-on"]').exists()).toBe(false);
  });

  it('flags radios the node does not have', async () => {
    const wrapper = await mountWith([
      { ...C0FFEE_RULE, then: { action: 'allow', tx_radios: ['link'] } },
    ]);
    await button(wrapper, 'Edit').trigger('click');
    expect(wrapper.get('[data-testid="repeat-on-unknown"]').text()).toContain(
      'no radio called link',
    );
  });

  it('checks a last hop is hex', async () => {
    const wrapper = await mountWith([
      { ...C0FFEE_RULE, if: { field: 'last_hop', op: 'starts_with', value: 'C0F' } },
    ]);
    await button(wrapper, 'Edit').trigger('click');
    await button(wrapper, 'Save Rule').trigger('click');
    expect(wrapper.get('.modal-backdrop').text()).toContain('Invalid repeater ID "C0F"');
  });
});
