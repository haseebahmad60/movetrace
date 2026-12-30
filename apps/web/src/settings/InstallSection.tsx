import { install, useInstall } from '../install/install';
import { installSteps, startsEmpty } from '../install/steps';
import { hrefFor } from '../ui/nav';
import { Result, Row, Section, useAction } from './parts';

/** Movetrace as an app on this computer or phone (D-600). */
export function InstallSection() {
  const state = useInstall();
  const { busy, outcome, run } = useAction();
  const empty = startsEmpty(navigator);
  return (
    <Section id="app" title="Movetrace app">
      <Row
        name="install"
        title={state === 'app' ? 'This is the app' : 'Movetrace on this device'}
        help={
          state === 'app' ? (
            <>
              <p>
                It opens without internet. When a new version is out, "Update ready" shows at the
                top.
              </p>
              {!empty && (
                <p>
                  On Android and Windows you can share a game from Chess.com to Movetrace, and its
                  review opens.
                </p>
              )}
            </>
          ) : state === 'installed' ? (
            'Installed. Open it like your other apps. Your games are already in it.'
          ) : (
            <>
              <p>
                It gets its own icon and window, and opens without internet. It is free, small, and
                you can remove it like any other app.
              </p>
              {state === 'by-hand' && <p>{installSteps(navigator)}</p>}
            </>
          )
        }
        control={
          state === 'ready' && (
            <button type="button" disabled={busy} onClick={() => void run(install)}>
              Install
            </button>
          )
        }
      >
        <Result of={outcome} />
      </Row>
      {empty && (
        <Row
          name="install-data"
          title="Your games in the app"
          help={
            <>
              Apple keeps the data of the app and the browser apart, so the app starts without
              games. {state === 'app' ? 'Import them' : 'Import them there'} from Chess.com again.
              To keep the analysis too, export a backup in the browser and import it in the app,
              both under <a href={hrefFor('settings', { section: 'data' })}>Your data</a>.
            </>
          }
        />
      )}
    </Section>
  );
}
