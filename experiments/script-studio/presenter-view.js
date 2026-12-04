import { createPresenterView } from '../../assets/js/presenter/view.js?v=1.1.100';
import { validState, validAction } from './presenter-core.js?v=1.1.90';
createPresenterView({ validateState: validState, validateAction: validAction });
