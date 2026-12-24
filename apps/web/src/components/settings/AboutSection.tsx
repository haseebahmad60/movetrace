import { release } from '../../errors';
import { BUY_ME_A_COFFEE_URL, SOURCE_URL } from '../../links';
import { Section } from './parts';

export function AboutSection() {
  return (
    <Section id="about" title="About">
      <div className="setting">
        <div>
          <p>
            Movetrace is free and open source, under the GPL-3 license. It has no ads and no
            tracking.
          </p>
          <ul className="about-links">
            <li>
              <a href={`${SOURCE_URL}/issues/new`} target="_blank" rel="noreferrer">
                Report a problem or ask for something
              </a>{' '}
              <span className="muted small">(on GitHub, needs an account there)</span>
            </li>
            <li>
              <a href={SOURCE_URL} target="_blank" rel="noreferrer">
                Source code
              </a>
            </li>
            <li>
              <a href="/privacy.html">Privacy policy</a>
            </li>
            {BUY_ME_A_COFFEE_URL && (
              <li>
                <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
                  Buy me a coffee
                </a>
              </li>
            )}
          </ul>
          <p className="muted small">Version {release().slice(0, 7)}</p>
        </div>
      </div>
    </Section>
  );
}
